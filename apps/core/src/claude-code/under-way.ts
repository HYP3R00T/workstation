// What Claude Code has running: a command or a helper holds up its turn, until a message comes that is to join the work.
// Then it goes on behind the turn, as with Ctrl+B in a terminal, and its end is told in the conversation.
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import type { Said } from "./said.ts";

/** The most of a command's output that is told with its end. */
const MOST_TOLD = 4000;

export class UnderWay {
  /** Claude Code's tasks by their id: the step each is, and whether it runs behind the turn. */
  readonly #tasks = new Map<string, { step: string; behind: boolean }>();
  readonly #move: (step: string) => void;
  readonly #wanted: () => Promise<boolean>;

  constructor(move: (step: string) => void, wanted: () => Promise<boolean>) {
    this.#move = move;
    this.#wanted = wanted;
  }

  get behind(): boolean {
    return [...this.#tasks.values()].some(({ behind }) => behind);
  }

  /** `shown`: whether a step is one of the turn's own. A helper's steps move with the helper. */
  hear(said: Said, shown: (step: string) => boolean): void {
    const { subtype, task_id: id, tool_use_id: step } = said;
    if (id === undefined) return;
    if (subtype === "task_started" && step !== undefined && shown(step)) {
      this.#tasks.set(id, { step, behind: said.is_backgrounded === true });
      // Claude Code names a command only after some seconds, so a message may have come before.
      void this.makeWay();
    } else if (subtype === "task_updated") {
      const task = this.#tasks.get(id);
      if (task !== undefined && said.patch?.is_backgrounded === true)
        task.behind = true;
    } else if (subtype === "task_notification") this.#tasks.delete(id);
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
  return {
    id: part(prompt, "task-id") ?? "",
    text: [plain(part(prompt, "summary") ?? "It ended."), result]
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
