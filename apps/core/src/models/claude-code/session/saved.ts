// What Workstation keeps about each conversation's Claude Code session, so that a session goes on after Core or the
// computer restarts: where Claude Code saved it, the process it ran in, what it was already told, and which steps of the
// round under way have begun. One small file each, in Core's own folder.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { needSystemProgram } from "../../../base/shared/system-programs.ts";
import type { LookedAt } from "../../programs/program.ts";
import type { Behind } from "./under-way.ts";

type SavedCall = {
  /** Claude Code's name for the tool. */
  tool: string;
  input: Record<string, unknown>;
  /** One of Workstation's own tools, which Core runs. */
  own: boolean;
  /** When it was let go; absent while it waits. */
  startedAt?: number;
  /** What the owner's hooks made of its result; null when they let it be, absent while they have not looked. */
  looked?: LookedAt | null;
};

export type Saved = {
  /** The id Durable gives a conversation's model session. */
  key: string;
  conversation?: number;
  /** The account that answered last. */
  account?: string;
  /** When the session began. */
  began?: number;
  /** Claude Code's session and the file it is saved in. */
  session?: string;
  transcript?: string | undefined;
  /** The last process, and when it began: an id alone may be another program's by now. */
  process?: { pid: number; began: string };
  /** How many inputs (messages and results) it was given, and which came last. */
  inputs: number;
  last?: string | undefined;
  /** The paragraphs of the instructions it began with, and those it knows now, as short hashes. */
  first: string[];
  /** Which of the first were of what changes all the time. */
  state?: string[];
  told: string[];
  /** The round under way. */
  calls: Record<string, SavedCall>;
  /** What hooks made of results that were looked at only after a restart: said as the session goes on. */
  late?: string[];
  /** What goes on behind the turn, to tell of when it is cut off. */
  behind?: Behind[];
  /** How many of the first inputs it has only in short: those before it began, or before its newest summary. */
  short?: number;
  /** It knows all of a talk of which the record has only an account by now. */
  beyond?: boolean;
  /** Claude Code's newest summary of the session, and how many inputs it covers. */
  summary?: { text: string; inputs: number; last?: string | undefined };
};

/** When a process began, as the system tells it; undefined when there is none. */
export function beganAt(pid: number): string | undefined {
  try {
    const said = execFileSync(
      needSystemProgram("ps"),
      ["-o", "lstart=", "-p", String(pid)],
      {
        encoding: "utf8",
        env: { ...process.env, LC_ALL: "C" },
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
    return said === "" ? undefined : said;
  } catch {
    return undefined;
  }
}

export class SavedSessions {
  readonly #folder: string;
  readonly #all = new Map<string, Saved>();

  constructor(folder: string) {
    this.#folder = folder;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(".json")) continue;
      try {
        const saved = JSON.parse(
          readFileSync(join(folder, name), "utf8"),
        ) as Saved;
        this.#all.set(saved.key, saved);
      } catch {
        // Half written: that conversation starts from a handover.
      }
    }
  }

  /** A file of its own beside the records, such as what a session is started with. */
  path(name: string): string {
    return join(this.#folder, name);
  }

  get(key: string): Saved | undefined {
    return this.#all.get(key);
  }

  /** The file of a conversation's newest session, also when it was asked nothing since Core started. */
  transcriptOf(conversation: number): string | undefined {
    return this.all().findLast(
      (saved) =>
        saved.conversation === conversation && saved.transcript !== undefined,
    )?.transcript;
  }

  /** A conversation's session, also when it was asked nothing since Core started. */
  of(conversation: number): Saved | undefined {
    return this.all().findLast((saved) => saved.conversation === conversation);
  }

  all(): Saved[] {
    return [...this.#all.values()];
  }

  /** The session a call of its round under way belongs to. */
  byCall(id: string): Saved | undefined {
    for (const saved of this.#all.values())
      if (saved.calls[id] !== undefined) return saved;
    return undefined;
  }

  /** Core is just back: a session is told this as it goes on. */
  tellLater(id: string, said: string): void {
    const saved = this.byCall(id);
    if (saved === undefined) return;
    saved.late = [...(saved.late ?? []), said];
    this.write(saved);
  }

  fresh(key: string): Saved {
    const saved: Saved = {
      ...{ key, began: Date.now() },
      ...{ inputs: 0, first: [], told: [], calls: {} },
    };
    this.#all.set(key, saved);
    return saved;
  }

  /** Written whole before the next step, so that what it says is never behind what ran. */
  write(saved: Saved): void {
    const path = this.path(`${saved.key}.json`);
    writeFileSync(`${path}.new`, JSON.stringify(saved), { mode: 0o600 });
    renameSync(`${path}.new`, path);
  }

  forget(key: string): void {
    this.#all.delete(key);
    rmSync(this.path(`${key}.json`), { force: true });
  }
}
