// The questions a conversation waits on: `ask_human`'s, a built-in tool's own, a script's, and those of the owner's hooks.
import type { AskQuestion, Live } from "@workstation/protocol";
import { builtinQuestion } from "../../agent/builtins/kernel.ts";
import { ASK_TOOL, callOf, linkedAgent } from "../../agent/tools/ask.ts";
import { parseQuestion } from "../../agent/tools/ask-check.ts";
import type {
  EntryRecord,
  LiveState,
  TaskId,
} from "../../models/engine/durable.ts";

/**
 * The questions a conversation waits on now, for Core's question index: each with the background agent its call links
 * it to, and every call that is still asleep (a question whose call no longer sleeps is not waiting anymore).
 */
export type WaitingAsks = {
  asks: { callId: string; question: AskQuestion; agent?: number }[];
  sleeping: ReadonlySet<string>;
};

/** Who follows a conversation's questions. */
export type AskWatch = {
  /** Told what it waits on whenever that changes, and once when it opens. */
  changed: (waiting: WaitingAsks) => void;
  /** The question that holds a call back: a hook's, or the tool's own. */
  held: (
    callId: string,
  ) => { callId: string; question: AskQuestion } | undefined;
};

/** What a call puts to the owner while it sleeps: `ask_human`'s question, or a built-in tool's own. */
function questionOf(tool: string, args: unknown): AskQuestion | undefined {
  if (tool !== ASK_TOOL) {
    const own = builtinQuestion(tool, args);
    return own && { ...own, cardOnly: true };
  }
  const question = parseQuestion(args);
  return typeof question === "string" ? undefined : question;
}

type Waiting = NonNullable<Live["asks"]>;

export class WaitingQuestions {
  readonly #watch: AskWatch | undefined;
  /** Questions by call ID, read from the answers that made them; the newest few. */
  readonly #questions = new Map<string, AskQuestion>();
  /** The background agent each of those calls links its question to, when it names one. */
  readonly #links = new Map<string, number>();
  /** Tool tasks by call ID in the current round, for delivering answers. */
  #toolTasks = new Map<string, TaskId>();
  #waiting: Waiting = [];
  /** What the watch was last told, as JSON. */
  #told = "";

  constructor(watch: AskWatch | undefined) {
    this.#watch = watch;
  }

  /** How many it waits on now. */
  get count(): number {
    return this.#waiting.length;
  }

  /** Remembers the questions that answers just written ask. */
  note(entries: readonly EntryRecord[]): void {
    for (const entry of entries) {
      const message = entry.model?.[0];
      if (entry.kind !== "pi.assistant" || message?.role !== "assistant")
        continue;
      for (const block of message.content) {
        if (block.type !== "toolCall") continue;
        const question = questionOf(block.name, block.arguments);
        if (question === undefined) continue;
        this.#questions.set(block.id, question);
        const agent =
          block.name === ASK_TOOL ? linkedAgent(block.arguments) : undefined;
        if (agent !== undefined) this.#links.set(block.id, agent);
        if (this.#questions.size > 20) {
          const oldest = this.#questions.keys().next().value ?? "";
          this.#questions.delete(oldest);
          this.#links.delete(oldest);
        }
      }
    }
  }

  /** The question a parked `ask_human` call is waiting on, with its task. */
  find(callId: string): { question: AskQuestion; taskId: TaskId } | undefined {
    const parked = this.#waiting.find((ask) => ask.callId === callId);
    const question = parked?.question ?? this.#questions.get(callId);
    const taskId = this.#toolTasks.get(callOf(callId));
    return parked !== undefined &&
      question !== undefined &&
      taskId !== undefined
      ? { question, taskId }
      : undefined;
  }

  /** The calls waiting on the owner's answer now. */
  all(): { callId: string; taskId: TaskId }[] {
    return this.#waiting.flatMap((ask) => {
      const taskId = this.#toolTasks.get(callOf(ask.callId));
      return taskId === undefined ? [] : [{ callId: ask.callId, taskId }];
    });
  }

  /** Works out what it waits on now, tells the watch when that changed, and gives the questions. */
  waiting(liveDoc: LiveState | undefined, tools: Live["tools"]): Waiting {
    // Model-issued calls and the calls a script made through code mode (`<parent>/<key>`) are both answerable.
    const calls = [...(liveDoc?.tools ?? []), ...(liveDoc?.nestedTools ?? [])];
    this.#toolTasks = new Map(
      calls.flatMap((tool) =>
        tool.taskId === undefined ? [] : [[tool.callId, tool.taskId]],
      ),
    );
    // A hook may hold back any call, also one whose tool would ask something itself.
    const held = calls.flatMap(({ callId, status }) => {
      const ask = status === "sleeping" ? this.#watch?.held(callId) : undefined;
      return ask === undefined ? [] : [ask];
    });
    const holds = new Map(held.map((ask) => [callOf(ask.callId), ask.callId]));
    const asks = tools.flatMap((tool) => {
      if (holds.has(tool.callId)) return [];
      const question = this.#questions.get(tool.callId);
      return tool.status === "sleeping" && question !== undefined
        ? [{ callId: tool.callId, question }]
        : [];
    });
    // A script's `tools.ask_human(...)` has no assistant entry: its question is the call's own arguments.
    const nestedLinks = new Map<string, number>();
    for (const nested of liveDoc?.nestedTools ?? []) {
      if (nested.status !== "sleeping" || holds.has(nested.callId)) continue;
      const question = questionOf(nested.name, nested.arguments);
      if (question === undefined) continue;
      asks.push({ callId: nested.callId, question });
      const agent =
        nested.name === ASK_TOOL ? linkedAgent(nested.arguments) : undefined;
      if (agent !== undefined) nestedLinks.set(nested.callId, agent);
    }
    asks.push(...held);
    this.#waiting = asks;
    if (this.#watch !== undefined) {
      const sleeping = new Set(
        calls.flatMap((tool) =>
          tool.status !== "sleeping"
            ? []
            : [holds.get(tool.callId) ?? tool.callId],
        ),
      );
      const waiting: WaitingAsks = {
        asks: asks.map((ask) => {
          const agent =
            this.#links.get(ask.callId) ?? nestedLinks.get(ask.callId);
          return agent === undefined ? ask : { ...ask, agent };
        }),
        sleeping,
      };
      const json = JSON.stringify([waiting.asks, [...sleeping].sort()]);
      if (json !== this.#told) {
        this.#told = json;
        this.#watch.changed(waiting);
      }
    }
    return asks;
  }
}
