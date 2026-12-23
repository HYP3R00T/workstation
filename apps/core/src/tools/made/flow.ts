// Runs a tool made of steps. Each step is a call of the conversation's own tools (`agent`, `bash`, `ask_human` or the
// one it names), owned by this call: hooks, switches, limits, the record and Stop count for it as for any other call.
// While a step works this call sleeps. When it wakes, also after a restart, it goes through the steps again from the
// first; those that ended give back what they gave, so nothing but the file needs to be kept.
import type { RunStep } from "@workstation/protocol";
import type { Context } from "../../engine/chord-context.ts";
import type { JsonValue } from "../../engine/chord-json.ts";
import type {
  JsonObject,
  NestedToolExecutionResult,
  TaskId,
  ToolExecutionApi,
  ToolRegistration,
} from "../../engine/durable.ts";
import { given } from "../../shared/given.ts";
import { hasOpenQuestions } from "../agent/child.ts";
import {
  commandWith,
  fillJson,
  fillText,
  type Gave,
  type Known,
  type Step,
} from "./steps.ts";

type Outcome = Awaited<ReturnType<ToolRegistration["execute"]>>;

/** How often a step that may run twice does so after restarts, before the owner is asked. */
const MOST_AGAIN = 3;
/** How much of what a step gave the report of a run that stopped holds. */
const MOST_SHOWN = 1500;
const MOST_ASKED = 6000;

const cut = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most)}\n…` : text;

const words = (value: JsonValue | undefined): string =>
  typeof value === "string" ? value : JSON.stringify(value);

/** What a step calls: a tool of the conversation, and its input. */
function callOf(
  step: Step,
  known: Known,
  before: Gave | undefined,
): { name: string; args: JsonObject } {
  if (step.kind === "command")
    return {
      name: "bash",
      args: {
        command: commandWith(step.body, known),
        ...given({ timeout: step.timeout }),
      },
    };
  if (step.kind === "tool")
    return {
      name: step.tool ?? "",
      args: fillJson(JSON.parse(step.body || "{}"), known) as JsonObject,
    };
  const task = [
    fillText(step.body, known),
    ...(known.feedback === "" || /\{\{\s*feedback\s*\}\}/.test(step.body)
      ? []
      : [
          ...(before === undefined
            ? []
            : [`Your earlier answer:\n${before.text}`]),
          `What must change:\n${known.feedback}`,
        ]),
    step.back === undefined
      ? "Your answer is handed on as it is: write only what was asked for, with no report around it."
      : `You check this work. End with the line "Verdict: pass", or with "Verdict: back" when it must change: then say what, as all you wrote goes back to whoever did it.`,
  ].join("\n\n");
  return {
    name: "agent",
    args: {
      task,
      ...given({ agent: step.as, model: step.model, effort: step.effort }),
    },
  };
}

/** What a call gave, in words and as a value. */
function gaveBy({
  structuredOutput: value,
  diagnostics,
}: NestedToolExecutionResult): Gave {
  if (value === undefined)
    return {
      text: diagnostics.map(({ message }) => message).join("\n"),
      value: "",
    };
  // A command's value is what it printed.
  const printed =
    typeof value === "object" &&
    value !== null &&
    "exitCode" in value &&
    "output" in value
      ? value.output
      : undefined;
  const text = (
    Array.isArray(value)
      ? value.map((block) =>
          typeof block === "object" && block !== null && "text" in block
            ? String(block.text)
            : "",
        )
      : [words(printed ?? value)]
  )
    .join("")
    .trim();
  return { text, value: printed === undefined ? value : text };
}

const verdictOf = (text: string): string | undefined =>
  [...text.matchAll(/\bverdict\W+(pass|back)\b/gi)].at(-1)?.[1]?.toLowerCase();

/** Thrown to let the call sleep until a step's call ends. */
class Sleep {
  readonly on: TaskId;
  constructor(on: TaskId) {
    this.on = on;
  }
}
/** Thrown to end the run, with what the agent reads. */
class Stop {
  readonly why: string;
  constructor(why: string) {
    this.why = why;
  }
}

export async function runSteps(
  steps: readonly Step[],
  input: Readonly<Record<string, unknown>>,
  api: ToolExecutionApi,
  context: Context,
): Promise<Outcome> {
  const view: RunStep[] = steps.map(({ name, kind }) => ({
    name,
    kind,
    state: "waiting",
    tries: 0,
  }));
  const gave: Record<string, Gave> = {};
  const backs = new Map<string, number>();
  let feedback: { to: string; text: string } | undefined;
  let calls = 0;

  /** Makes a call, or finds it when it was made already, and returns what it gave once it has ended. */
  const call = async (at: RunStep, name: string, args: JsonObject) => {
    const key = `${at.name}-${++calls}`;
    // As it was made first: a later version of Workstation may word a task in another way.
    const kept = await api.memo<JsonObject>(`args:${key}`, args, context);
    const since = await api.memo(`from:${key}`, api.now(), context);
    const made = await api.executeTool(name, kept, context, {
      key,
      wait: false,
    });
    const task = await api.getTask(made.taskId, context);
    if (task?.state.status !== "terminal") {
      at.since = since;
      at.call = key;
      throw new Sleep(made.taskId);
    }
    const result = await made.result(context);
    const ended = await api.memo(`to:${key}`, api.now(), context);
    return { result, ms: ended - since };
  };

  /** Puts a question to the person and returns what they said. Without a yes or an answer the run stops. */
  const ask = async (at: RunStep, question: JsonObject): Promise<JsonValue> => {
    at.state = "asking";
    const { result } = await call(at, "ask_human", question);
    const said = result.details as
      | { outcome?: string; value?: JsonValue; note?: string }
      | undefined;
    if (said?.outcome === "answered" && said.value !== undefined)
      return said.value;
    throw new Stop(
      result.isError
        ? `It needs the person here, and could not ask: ${gaveBy(result).text}`
        : said?.outcome === "discuss"
          ? "The person wrote in the chat instead of answering: end your turn and read it."
          : "The person declined.",
    );
  };

  /** Sends the work back to an earlier step. Returns where to go on. */
  const sendBack = (step: Step, text: string): number => {
    const to = steps.findIndex((item) => item.name === step.back);
    const times = (backs.get(step.name) ?? 0) + 1;
    backs.set(step.name, times);
    if (times > step.most)
      throw new Stop(
        `It sent the work back ${step.most} times and still finds:\n${text}`,
      );
    for (const item of view.slice(to)) item.state = "waiting";
    feedback = { to: step.back ?? "", text };
    return to;
  };

  // Without fields that are undefined, which Durable does not keep.
  const shown = (): JsonValue => JSON.parse(JSON.stringify({ steps: view }));
  let index = 0;
  let again = 0;
  let agreed = false;
  try {
    for (;;) {
      const step = steps[index];
      const at = view[index];
      if (step === undefined || at === undefined) break;
      const known: Known = {
        input,
        gave,
        feedback: feedback?.to === step.name ? feedback.text : "",
      };
      let next: ReturnType<typeof callOf>;
      try {
        next = callOf(step, known, gave[step.name]);
      } catch (error) {
        throw new Stop(error instanceof Error ? error.message : String(error));
      }
      if (step.ask !== undefined && !agreed) {
        const said = await ask(at, {
          title: step.ask,
          message: cut(
            step.kind === "agent"
              ? String(next.args.task)
              : step.kind === "command"
                ? String(next.args.command)
                : Object.entries(next.args)
                    .map(([key, value]) => `${key}: ${words(value)}`)
                    .join("\n"),
            MOST_ASKED,
          ),
          kind: "single",
          options: [
            { id: "yes", label: "Yes, go on" },
            { id: "no", label: "No, stop here" },
          ],
          ...(step.back === undefined ? {} : { allowOther: true }),
        });
        if (said === "no") throw new Stop("The person said no.");
        // Their own words say what to change.
        if (said !== "yes") {
          index = sendBack(step, String(said));
          continue;
        }
        agreed = true;
      }
      at.state = "working";
      at.tries++;
      const { result, ms } = await call(at, next.name, next.args);
      at.ms = (at.ms ?? 0) + ms;
      const child = (result.details as { conversationId?: number } | undefined)
        ?.conversationId;
      if (typeof child === "number") at.conversationId = child;
      const got = gaveBy(result);

      // A restart cut it off, and nobody knows how far it came.
      if (result.diagnostics.some(({ code }) => code === "interrupted")) {
        if (step.repeat && ++again <= MOST_AGAIN) continue;
        const said = await ask(at, {
          title: `A restart cut off ${step.name}. Run it again?`,
          message: cut(
            `It may have done its work already.\n\n${got.text}`,
            MOST_ASKED,
          ),
          kind: "single",
          options: [
            { id: "again", label: "Run it again" },
            { id: "done", label: "It is done, go on" },
            { id: "stop", label: "Stop here" },
          ],
        });
        if (said === "again") continue;
        if (said === "stop") throw new Stop("The person stopped it.");
      } else if (step.kind === "agent") {
        if (result.isError) throw new Stop(got.text);
        const verdict =
          step.back === undefined ? undefined : verdictOf(got.text);
        if (verdict === undefined && hasOpenQuestions(got.text)) {
          const said = await ask(at, {
            title: `${step.name} has a question`,
            message: cut(got.text, MOST_ASKED),
            kind: "text",
          });
          feedback = {
            to: step.name,
            text: `The person answers your questions: ${String(said)}`,
          };
          gave[step.name] = got;
          continue;
        }
        if (step.back !== undefined && verdict !== "pass") {
          agreed = false;
          index = sendBack(step, got.text);
          at.state = "back";
          continue;
        }
      } else if (result.isError) {
        // One that never ran found nothing wrong with the work.
        if (step.back === undefined || result.structuredOutput === undefined)
          throw new Stop(got.text || "It failed and said nothing.");
        agreed = false;
        index = sendBack(step, got.text || "It failed and said nothing.");
        at.state = "back";
        continue;
      }
      gave[step.name] = got;
      if (feedback?.to === step.name) feedback = undefined;
      again = 0;
      agreed = false;
      at.state = "done";
      index++;
    }
  } catch (end) {
    if (end instanceof Sleep) {
      await api.details(shown(), context);
      return { kind: "wait", on: [end.on], policy: "allSettled" };
    }
    if (!(end instanceof Stop)) throw end;
    const at = view[index];
    if (at !== undefined) at.state = "failed";
    const so = steps.flatMap(({ name }) =>
      gave[name] === undefined
        ? []
        : [`## ${name}\n${cut(gave[name].text, MOST_SHOWN)}`],
    );
    return {
      output: [
        {
          type: "text",
          text: [
            `Stopped at the step ${steps[index]?.name}. ${end.why}`,
            ...(so.length === 0
              ? []
              : ["What the steps gave until then:", ...so]),
          ].join("\n\n"),
        },
      ],
      isError: true,
      details: shown(),
    };
  }
  return {
    output: [
      { type: "text", text: gave[steps.at(-1)?.name ?? ""]?.text || "Done." },
    ],
    details: shown(),
  };
}
