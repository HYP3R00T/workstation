// Runs a tool made of steps. Each step is a call of the conversation's own tools (`agent`, `bash`, `ask_human` or the
// one it names), owned by this call: hooks, switches, limits, the record and Stop count for it as for any other call.
// While a step works this call sleeps. When it wakes, also after a restart, it goes through the steps again from the
// first; those that ended give back what they gave, so nothing but the file needs to be kept.
import type { RunStep } from "@workstation/protocol";
import type { Context } from "../../../models/engine/chord-context.ts";
import type { JsonValue } from "../../../models/engine/chord-json.ts";
import type {
  JsonObject,
  TaskId,
  ToolExecutionApi,
  ToolRegistration,
} from "../../../models/engine/durable.ts";
import { hasOpenQuestions } from "../agent/child.ts";
import { callOf, gaveBy, verdictOf, words } from "./step-calls.ts";
import type { Gave } from "./step-values.ts";
import type { Step } from "./steps.ts";

type Outcome = Awaited<ReturnType<ToolRegistration["execute"]>>;
type Ended = Awaited<ReturnType<Flow["call"]>>["result"];
/** Whether the run goes on with the next step, or with what `index` says now: the same step or an earlier one. */
type Then = "next" | "again";

/** How often a step that may run twice does so after restarts, before the owner is asked. */
const MOST_AGAIN = 3;
/** How much of what a step gave the report of a run that stopped holds. */
const MOST_SHOWN = 1500;
const SAID_NOTHING = "It failed and said nothing.";

const cut = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most)}\n…` : text;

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

export function runSteps(
  steps: readonly Step[],
  input: Readonly<Record<string, unknown>>,
  api: ToolExecutionApi,
  context: Context,
): Promise<Outcome> {
  return new Flow(steps, input, api, context).run();
}

/** One run through the steps. */
class Flow {
  readonly #steps: readonly Step[];
  readonly #input: Readonly<Record<string, unknown>>;
  readonly #api: ToolExecutionApi;
  readonly #context: Context;
  /** The steps as the owner sees them. */
  readonly #view: RunStep[];
  readonly #gave: Record<string, Gave> = {};
  /** How often each step that checks sent the work back. */
  readonly #backs = new Map<string, number>();
  #feedback: { to: string; text: string } | undefined;
  #calls = 0;
  #index = 0;
  /** How often the step was made again after a restart. */
  #again = 0;
  /** The person said yes to the step. */
  #agreed = false;

  constructor(
    steps: readonly Step[],
    input: Readonly<Record<string, unknown>>,
    api: ToolExecutionApi,
    context: Context,
  ) {
    this.#steps = steps;
    this.#input = input;
    this.#api = api;
    this.#context = context;
    this.#view = steps.map(({ name, kind }) => ({
      name,
      kind,
      state: "waiting",
      tries: 0,
    }));
  }

  async run(): Promise<Outcome> {
    try {
      for (;;) {
        const step = this.#steps[this.#index];
        const at = this.#view[this.#index];
        if (step === undefined || at === undefined) break;
        if ((await this.#take(step, at)) === "again") continue;
        if (this.#feedback?.to === step.name) this.#feedback = undefined;
        this.#again = 0;
        this.#agreed = false;
        at.state = "done";
        this.#index++;
      }
    } catch (end) {
      if (end instanceof Sleep) {
        await this.#api.details(this.#shown(), this.#context);
        return { kind: "wait", on: [end.on], policy: "allSettled" };
      }
      if (end instanceof Stop) return this.#stopped(end.why);
      throw end;
    }
    const last = this.#gave[this.#steps.at(-1)?.name ?? ""];
    return {
      output: [{ type: "text", text: last?.text || "Done." }],
      details: this.#shown(),
    };
  }

  /** Takes one step: asks first where it says so, makes its call and looks at what came of it. */
  async #take(step: Step, at: RunStep): Promise<Then> {
    const next = this.#callOf(step);
    if (step.ask !== undefined && !this.#agreed) {
      const said = await this.#askBefore(step, step.ask, at, next.args);
      if (said === "again") return said;
      this.#agreed = true;
    }
    at.state = "working";
    at.tries++;
    const { result, ms } = await this.call(at, next.name, next.args);
    at.ms = (at.ms ?? 0) + ms;
    const child = (result.details as { conversationId?: number } | undefined)
      ?.conversationId;
    if (typeof child === "number") at.conversationId = child;
    const got = gaveBy(result);
    const then = result.diagnostics.some(({ code }) => code === "interrupted")
      ? await this.#afterCutOff(step, at, got)
      : step.kind === "agent"
        ? await this.#afterAgent(step, at, result, got)
        : this.#afterCall(step, at, result, got);
    if (then === "next") this.#gave[step.name] = got;
    return then;
  }

  #callOf(step: Step): ReturnType<typeof callOf> {
    const { to, text } = this.#feedback ?? {};
    const known = {
      input: this.#input,
      gave: this.#gave,
      feedback: to === step.name ? (text ?? "") : "",
    };
    try {
      return callOf(step, known, this.#gave[step.name]);
    } catch (error) {
      throw new Stop(error instanceof Error ? error.message : String(error));
    }
  }

  /** The person's yes to a step. Words of their own say what to change, and send the work back. */
  async #askBefore(
    step: Step,
    title: string,
    at: RunStep,
    args: JsonObject,
  ): Promise<Then> {
    const said = await this.#ask(at, {
      title,
      // All of it, however long: the yes is for this.
      message:
        step.kind === "command"
          ? String(args.command)
          : Object.entries(args)
              .map(([key, value]) => `${key}: ${words(value)}`)
              .join("\n"),
      kind: "single",
      options: [
        { id: "yes", label: "Yes, go on" },
        { id: "no", label: "No, stop here" },
      ],
      ...(step.back === undefined ? {} : { allowOther: true }),
    });
    if (said === "no") throw new Stop("The person said no.");
    if (said === "yes") return "next";
    this.#sendBack(step, String(said));
    return "again";
  }

  /** A restart cut the call off, and nobody knows how far it came. */
  async #afterCutOff(step: Step, at: RunStep, got: Gave): Promise<Then> {
    if (step.repeat && ++this.#again <= MOST_AGAIN) return "again";
    const said = await this.#ask(at, {
      title: `A restart cut off ${step.name}. Run it again?`,
      message: `It may have done its work already.\n\n${got.text}`,
      kind: "single",
      options: [
        { id: "again", label: "Run it again" },
        { id: "done", label: "It is done, go on" },
        { id: "stop", label: "Stop here" },
      ],
    });
    if (said === "stop") throw new Stop("The person stopped it.");
    return said === "again" ? "again" : "next";
  }

  async #afterAgent(
    step: Step,
    at: RunStep,
    { isError }: Ended,
    got: Gave,
  ): Promise<Then> {
    if (isError) throw new Stop(got.text);
    const verdict = step.back === undefined ? undefined : verdictOf(got.text);
    if (verdict === undefined && hasOpenQuestions(got.text)) {
      const said = await this.#ask(at, {
        title: `${step.name} has a question`,
        message: got.text,
        kind: "text",
      });
      this.#feedback = {
        to: step.name,
        text: `The person answers your questions: ${String(said)}`,
      };
      this.#gave[step.name] = got;
      return "again";
    }
    if (step.back === undefined || verdict === "pass") return "next";
    return this.#failedCheck(step, at, got.text);
  }

  #afterCall(
    step: Step,
    at: RunStep,
    { isError, structuredOutput }: Ended,
    got: Gave,
  ): Then {
    if (!isError) return "next";
    // One that never ran found nothing wrong with the work.
    if (step.back === undefined || structuredOutput === undefined)
      throw new Stop(got.text || SAID_NOTHING);
    return this.#failedCheck(step, at, got.text || SAID_NOTHING);
  }

  #failedCheck(step: Step, at: RunStep, text: string): Then {
    this.#agreed = false;
    this.#sendBack(step, text);
    at.state = "back";
    return "again";
  }

  /** Sends the work back to an earlier step, where the run goes on. */
  #sendBack(step: Step, text: string): void {
    const to = this.#steps.findIndex((item) => item.name === step.back);
    const times = (this.#backs.get(step.name) ?? 0) + 1;
    this.#backs.set(step.name, times);
    if (times > step.most)
      throw new Stop(
        `It sent the work back ${step.most} times and still finds:\n${text}`,
      );
    for (const item of this.#view.slice(to)) item.state = "waiting";
    this.#feedback = { to: step.back ?? "", text };
    this.#index = to;
  }

  /** Puts a question to the person and returns what they said. Without a yes or an answer the run stops. */
  async #ask(at: RunStep, question: JsonObject): Promise<JsonValue> {
    at.state = "asking";
    const { result } = await this.call(at, "ask_human", question);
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
  }

  /** Makes a call, or finds it when it was made already, and returns what it gave once it has ended. */
  async call(at: RunStep, name: string, args: JsonObject) {
    const api = this.#api;
    const context = this.#context;
    const key = `${at.name}-${++this.#calls}`;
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
  }

  #stopped(why: string): Outcome {
    const at = this.#view[this.#index];
    if (at !== undefined) at.state = "failed";
    const so = this.#steps.flatMap(({ name }) => {
      const gave = this.#gave[name];
      return gave === undefined
        ? []
        : [`## ${name}\n${cut(gave.text, MOST_SHOWN)}`];
    });
    return {
      output: [
        {
          type: "text",
          text: [
            `Stopped at the step ${this.#steps[this.#index]?.name}. ${why}`,
            ...(so.length === 0
              ? []
              : ["What the steps gave until then:", ...so]),
          ].join("\n\n"),
        },
      ],
      isError: true,
      details: this.#shown(),
    };
  }

  /** Without fields that are undefined, which Durable does not keep. */
  #shown(): JsonValue {
    return JSON.parse(JSON.stringify({ steps: this.#view }));
  }
}
