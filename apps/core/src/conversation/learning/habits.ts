// Three habits, each with its own switch: an answer that promises something for later is followed by an offer to
// schedule it; a correction the person makes a second time by an offer to make it stick; and a call that fails the same
// way three times by its trace and a push to try another way. Words are checked first, here, and a small model is asked
// only about what those checks pick out, so an ordinary turn costs no call.
import type { Item } from "@workstation/protocol";
import { MESSAGE_TASK } from "../../agent/tools/agent/tasks.ts";
import { COMMAND_TASK } from "../../agent/tools/command/task.ts";
import {
  defineExtension,
  GenerationTask,
  hook,
  ToolTask,
} from "../../models/engine/durable.ts";
import { toItem } from "../../models/engine/mapping.ts";
import { oneLine, showStep } from "../../models/engine/trace.ts";
import type { Question } from "../../models/providers/decisions.ts";
import { hookNotice, NOT_RUN } from "../hooks/hook-points.ts";
import { HostPart } from "../host/part.ts";
import {
  isCorrection,
  likeness,
  promiseIn,
  sameFailures,
  subjectOf,
} from "./habit-checks.ts";

/** Longer than this and the answer goes out as it is. */
const PATIENCE = 10_000;
/** Tools that see to something later: a run that used one has kept its promise. */
const KEEPS = new Set(["schedule", "wait", "commands", "agent"]);
const TRIES = 3;

type UserItem = Extract<Item, { kind: "user" }>;

export const byOwner = (item: Item | undefined): item is UserItem =>
  item?.kind === "user" &&
  (item.from === undefined || item.from.trust === "owner");

const wordsOf = (parts: readonly { type: string; text?: string }[]): string =>
  parts.map((part) => (part.type === "text" ? part.text : "")).join("");

export class Habits extends HostPart {
  /**
   * What to send the agent back with after `answer`, or undefined to let it stand. `recent` reads the conversation's
   * latest items, newest first.
   */
  async afterAnswer(
    id: number,
    answer: string,
    tools: ReadonlySet<string>,
    recent: () => Promise<Item[]>,
  ): Promise<string | undefined> {
    if (this.host.hooks.isHelper(id)) return undefined;
    return Promise.race([
      this.#answered(id, answer, tools, recent).catch((error: unknown) =>
        this.#gaveUp(error),
      ),
      new Promise<undefined>((resolve) => {
        setTimeout(() => resolve(undefined), PATIENCE).unref();
      }),
    ]);
  }

  /** A habit never stands in the way of an answer. */
  #gaveUp(error: unknown): undefined {
    this.env.log.warn("a habit could not be followed", { error });
    return undefined;
  }

  async #answered(
    id: number,
    answer: string,
    tools: ReadonlySet<string>,
    recent: () => Promise<Item[]>,
  ): Promise<string | undefined> {
    const on = this.env.habits();
    const unkept = await this.host.versions.unkept(id);
    if (!on.promises && !on.corrections && !unkept) return undefined;
    const promise =
      on.promises && tools.has("schedule") && !this.#isWoken(id)
        ? promiseIn(answer)
        : undefined;
    if (promise === undefined && !on.corrections && !unkept) return undefined;
    const items = await recent();
    const at = items.findIndex((item) => item.kind === "user");
    const asked = items[at];
    // Only an answer to the person: one that Core or an agent asked for is never sent back, nor is the same one twice.
    if (!byOwner(asked)) return undefined;
    if (unkept) return this.host.versions.offer();
    const since = items.slice(0, at);
    const notes = await Promise.all([
      promise === undefined || since.some(keeps)
        ? undefined
        : this.#promised(id, promise),
      on.corrections &&
      isCorrection(asked.text.text) &&
      items.slice(at + 1).some((item) => item.kind === "assistant")
        ? this.#corrected(id, asked)
        : undefined,
    ]);
    const said = notes.filter((note) => note !== undefined);
    return said.length === 0 ? undefined : said.join("\n\n");
  }

  /** Something it started still runs, and wakes it when it ends: that is how it keeps such a promise. */
  #isWoken(id: number): boolean {
    return (
      (this.env.claude?.code.behind(id).length ?? 0) > 0 ||
      this.host.runs.tasks.some(
        ({ conversationId, kind }) =>
          conversationId === id &&
          (kind === MESSAGE_TASK || kind === COMMAND_TASK),
      ) ||
      (this.store.state.work ?? []).some(
        ({ requestedBy, state }) =>
          requestedBy === id && (state === "running" || state === "queued"),
      )
    );
  }

  async #promised(id: number, promise: string): Promise<string | undefined> {
    const sure = await this.#sure(id, `The assistant said: ${promise}`, {
      type: "bool",
      instructions:
        "Does the assistant promise to do something itself at a later time, after this conversation has gone quiet?",
      criteria: {
        true: "It says it will act later, on its own.",
        false: "It describes what happens now, or what the person can do.",
      },
    });
    if (sure === false) return undefined;
    return `You said: "${promise}" Nothing is set up to do that: you stop when this answer ends. In a sentence or two, without repeating your answer, offer to schedule it with the schedule tool and say when it would run. Schedule it only once the person says yes.`;
  }

  /** The person corrected the same thing once before: the second time is when an offer is worth making. */
  async #corrected(id: number, asked: UserItem): Promise<string | undefined> {
    const words = asked.text.text;
    const subject = [...subjectOf(words)];
    if (subject.length === 0) return undefined;
    const before: { text: string; at: number | undefined }[] = [];
    for (const hit of await this.#earlier(id, subject.join(" "))) {
      if (hit.conversationId === id && hit.entryId >= asked.id) continue;
      if (likeness(words, hit.snippet.replace(/[«»]/g, "")) < 0.5) continue;
      const channel = await this.host.channels.channel(hit.conversationId);
      const item = await channel.stored.item(hit.entryId);
      this.host.channels.releaseChannel(hit.conversationId, channel);
      if (byOwner(item) && isCorrection(item.text.text))
        before.push({ text: item.text.text, at: hit.at });
    }
    const [first] = before;
    if (first === undefined || before.length > 1) return undefined;
    const sure = await this.#sure(
      id,
      `Then: ${oneLine(first.text)}\nNow: ${oneLine(words)}`,
      {
        type: "bool",
        instructions:
          "A person corrected an assistant twice. Do both corrections ask for the same thing?",
        criteria: {
          true: "Both ask for the same change in how the assistant works.",
          false: "They are about different things.",
        },
      },
    );
    // With no model to ask, only words that plainly match count.
    if (!(sure ?? (subject.length > 1 && likeness(words, first.text) >= 0.6)))
      return undefined;
    const day =
      first.at === undefined
        ? "before"
        : `on ${new Date(first.at).toISOString().slice(0, 10)}`;
    return `The person has corrected this once already, ${day}: "${oneLine(first.text)}" In a sentence or two, without repeating your answer, offer to make it stick: a hook if it must always or never happen, a skill if it is a way of doing something, a note if it is a preference. Make it only once they say yes.`;
  }

  /** What was said before about these words: in its project, or, outside every project, in conversations that are too. */
  async #earlier(id: number, query: string) {
    const { conversations, sections } = this.host.workspace();
    const stored = conversations.find((item) => item.id === id);
    const projectId =
      stored?.coordinatorOf ??
      sections.find((item) => item.id === stored?.sectionId)?.projectId;
    const found = await this.host.search.searchConversations(query, {
      projectId,
      limit: 12,
    });
    return found.filter(
      (hit) =>
        hit.role === "user" &&
        (projectId !== undefined ||
          hit.project === undefined ||
          hit.conversationId === id),
    );
  }

  /** Asks the decision model, or the background model in its place; undefined when neither can say. */
  async #sure(
    id: number,
    about: string,
    question: Question,
  ): Promise<boolean | undefined> {
    const decided = await this.host.background.decide(id, {
      about,
      questions: { sure: question },
      signal: AbortSignal.timeout(PATIENCE),
    });
    const answer = "answers" in decided ? decided.answers.sure : undefined;
    return answer?.type === "bool" ? answer.answer : undefined;
  }

  /** What to add to a failed result when the same call failed the same way before, on every third time. */
  async afterFailure(
    id: number,
    call: { name: string; arguments: Record<string, unknown> },
    error: string,
  ): Promise<string | undefined> {
    if (!this.env.habits().failures) return undefined;
    const run = await this.host.traces
      .run(id)
      .catch((problem: unknown) => this.#gaveUp(problem));
    if (run === undefined) return undefined;
    const before = sameFailures(run.steps, {
      name: call.name,
      text: oneLine(JSON.stringify(call.arguments)),
      error: oneLine(error),
    });
    if (before.length % TRIES !== TRIES - 1) return undefined;
    return [
      `This has now failed ${before.length + 1} times. The tries before:`,
      ...before.slice(-(TRIES - 1)).map((step) => showStep(step, run.at)),
      "Do not send it again as it is. Find out why it fails, try another way, or say what is in the way.",
    ].join("\n");
  }
}

const keeps = (item: Item): boolean =>
  item.kind === "assistant" &&
  item.blocks.some(
    (block) =>
      block.type === "toolCall" &&
      (KEEPS.has(block.name) ||
        /"background":\s*true/.test(block.arguments.text)),
  );

export function habitPoints(habitsNow: () => Habits | undefined) {
  return defineExtension({
    name: "workstation-habits",
    hooks: [
      hook(GenerationTask, {
        onYield: async (answer, api, context) => {
          if (answer.stopReason !== "stop") return undefined;
          const { tools, deferred } = await api.agent(context);
          const said = await habitsNow()?.afterAnswer(
            Number(api.conversationId),
            wordsOf(answer.content),
            new Set([...tools, ...deferred].map((tool) => tool.name)),
            async () =>
              (
                await api.entries(
                  { order: "descending" },
                  200,
                  undefined,
                  context,
                )
              ).items.flatMap((entry) => toItem(entry, true) ?? []),
          );
          return said === undefined
            ? undefined
            : { kind: "continue", continue: hookNotice(said) };
        },
      }),
      hook(ToolTask, {
        afterTool: async (call, result, api) => {
          if (
            result.isError !== true ||
            result.diagnostics?.some(({ code }) => NOT_RUN.has(code ?? ""))
          )
            return undefined;
          const said = await habitsNow()?.afterFailure(
            Number(api.conversationId),
            call,
            wordsOf(result.output ?? []),
          );
          return said === undefined
            ? undefined
            : {
                ...result,
                output: [
                  ...(result.output ?? []),
                  { type: "text" as const, text: `\n${said}` },
                ],
              };
        },
      }),
    ],
  });
}
