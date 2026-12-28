// What Claude Code has running: a command or a helper holds up its turn, until a message comes that is to join the work.
// Then it goes on behind the turn, as with Ctrl+B in a terminal, and its end is told in the conversation.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import type { Said } from "./said.ts";

/** Something that goes on behind the turn: a command, or an agent, which can be told more by its id. */
export type Behind = {
  id: string;
  title: string;
  since: number;
  agent: boolean;
  /** The step that started it, or told it more. */
  step?: string;
};

/** The most of a command's output that is told with its end. */
const MOST_TOLD = 4000;

export class UnderWay {
  /** Claude Code's tasks by their id: the step each is, and whether it runs behind the turn. */
  readonly #tasks = new Map<
    string,
    { step: string; behind: boolean; about: Behind }
  >();
  readonly #move: (step: string) => void;
  readonly #wanted: () => Promise<boolean>;
  /** Told when something begins or ends behind the turn. */
  readonly #changed: () => void;

  constructor(
    move: (step: string) => void,
    wanted: () => Promise<boolean>,
    changed: () => void,
  ) {
    this.#move = move;
    this.#wanted = wanted;
    this.#changed = changed;
  }

  get behind(): Behind[] {
    return [...this.#tasks.values()].flatMap(({ behind, about }) =>
      behind ? [about] : [],
    );
  }

  /** Whether it is under way, before or behind the turn. */
  has(id: string): boolean {
    return this.#tasks.has(id);
  }

  /**
   * `shown`: whether a step is one of the turn's own. A helper's steps move with the helper. An agent that is told more
   * after it ended begins again by itself, also when no turn is under way.
   */
  hear(said: Said, shown: (step: string) => boolean): void {
    const { subtype, task_id: id, tool_use_id: step } = said;
    if (id === undefined) return;
    const behind = said.is_backgrounded === true;
    if (
      subtype === "task_started" &&
      step !== undefined &&
      (shown(step) || (behind && said.owned_by_subagent !== true))
    ) {
      this.#tasks.set(id, {
        step,
        behind,
        about: {
          id,
          title: said.description ?? "A step",
          since: Date.now(),
          agent: said.task_type === "local_agent",
          step,
        },
      });
      if (behind) this.#changed();
      // Claude Code names a command only after some seconds, so a message may have come before.
      void this.makeWay();
    } else if (subtype === "task_updated") {
      const task = this.#tasks.get(id);
      if (task !== undefined && said.patch?.is_backgrounded === true) {
        task.behind = true;
        this.#changed();
      }
    } else if (subtype === "task_notification") {
      const task = this.#tasks.get(id);
      this.#tasks.delete(id);
      if (task?.behind === true) this.#changed();
    }
  }

  async makeWay(): Promise<void> {
    if (![...this.#tasks.values()].some(({ behind }) => !behind)) return;
    if (!(await this.#wanted())) return;
    for (const { step, behind } of this.#tasks.values())
      if (!behind) this.#move(step);
  }
}

type Ended = { id: string; text: string; file: string | undefined };

const part = (text: string, name: string): string | undefined =>
  new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim();

const plain = (text: string): string =>
  text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** What Claude Code would begin a turn of its own with; undefined for a message of Workstation's. */
export function endedIn(prompt: string | undefined): Ended | undefined {
  if (prompt?.trimStart().startsWith("<task-notification>") !== true)
    return undefined;
  const result = part(prompt, "result");
  const task = part(prompt, "task-id") ?? "";
  return {
    // An agent that is told more ends more than once, under the same id.
    id: `${task}:${createHash("sha256").update(prompt).digest("hex").slice(0, 16)}`,
    text: [
      plain(part(prompt, "summary") ?? "It ended."),
      result === undefined ? undefined : `${result}\n\n(agentId: ${task})`,
    ]
      .filter((text) => text !== undefined)
      .join("\n\n"),
    // A helper's result is in the message, and its file is its whole session.
    file: result === undefined ? part(prompt, "output-file") : undefined,
  };
}

/** Its end in words, with the last of what it printed. */
export async function saidOf({ text, file }: Ended): Promise<string> {
  if (file === undefined) return text;
  try {
    // An agent may write where this file is, so a link in its place is not followed.
    const from = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const { size } = await from.stat();
      const length = Math.min(size, MOST_TOLD);
      const { buffer } = await from.read(
        Buffer.alloc(length),
        0,
        length,
        size - length,
      );
      const printed = buffer.toString("utf8").trim();
      return `${text}\n\n${printed === "" ? "It printed nothing." : `The last it printed:\n${printed}`}`;
    } finally {
      await from.close();
    }
  } catch {
    return `${text}\n\nIts output: ${file}`;
  }
}
