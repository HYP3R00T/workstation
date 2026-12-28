// Each question an agent, a tool or a hook put to the owner, whole, with how it ended. The workspace keeps only the newest
// ones, for the cards; these stay, so that it can be judged later whether they were worth asking. It lies in the record's
// file (run-record.ts), out of agents' reach. See docs/designs/answers-and-history.md.
import type { DatabaseSync } from "node:sqlite";
import type { QuestionInfo } from "@workstation/protocol";
import type { Logger } from "../logging/logger.ts";

/** How many it keeps, and the longest text of one. */
const MOST = 20_000;
const TEXT = 8000;

export type AskedQuestion = {
  id: number;
  /** `questionKey`: the conversation and the call. */
  key: string;
  conversation: number;
  who: string;
  /** When it was asked, and when it was answered or stopped waiting. */
  at: number;
  ended: number;
  outcome: NonNullable<QuestionInfo["resolution"]>["outcome"];
  /** The title, what was said with it, and the choices with their reasons. */
  text: string;
  answer?: string;
  /** What the owner wrote with the answer, or instead of one. */
  note?: string;
  /** The owner had set it aside for later. */
  saved: boolean;
};

type Row = Omit<AskedQuestion, "answer" | "note" | "saved"> & {
  answer: string | null;
  note: string | null;
  saved: number;
};

export class Asked {
  readonly #db: DatabaseSync;
  readonly #log: Logger | undefined;

  constructor(db: DatabaseSync, log?: Logger) {
    this.#db = db;
    this.#log = log;
    db.exec(`
      CREATE TABLE IF NOT EXISTS asked (
        id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE, conversation INTEGER NOT NULL, who TEXT NOT NULL,
        at INTEGER NOT NULL, ended INTEGER NOT NULL, outcome TEXT NOT NULL, text TEXT NOT NULL, answer TEXT, note TEXT,
        saved INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  /** Never fails what it is about. One that is there already stays, but for its answer when `whole`. */
  add(asked: Omit<AskedQuestion, "id">, whole: boolean): void {
    const { key, conversation, who, at, ended, outcome, saved } = asked;
    try {
      const { lastInsertRowid } = this.#db
        .prepare(
          `INSERT INTO asked (key, conversation, who, at, ended, outcome, text, answer, note, saved)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (key) DO ${whole ? "UPDATE SET outcome = excluded.outcome, answer = excluded.answer, note = excluded.note, saved = max(saved, excluded.saved)" : "NOTHING"}`,
        )
        .run(
          ...[key, conversation, who, at, ended, outcome],
          asked.text.slice(0, TEXT),
          asked.answer?.slice(0, TEXT) ?? null,
          asked.note?.slice(0, TEXT) ?? null,
          saved ? 1 : 0,
        );
      this.#db
        .prepare("DELETE FROM asked WHERE id <= ?")
        .run(Number(lastInsertRowid) - MOST);
    } catch (error) {
      this.#log?.error("could not write down a question", { error });
    }
  }

  has(key: string): boolean {
    return (
      this.#db.prepare("SELECT 1 FROM asked WHERE key = ?").get(key) !==
      undefined
    );
  }

  /** The newest first, older than `before`, with these words. */
  find({
    query = "",
    before = Number.MAX_SAFE_INTEGER,
    count,
    in: only = () => true,
  }: {
    query?: string | undefined;
    before?: number | undefined;
    count: number;
    /** Only these conversations. */
    in?: (id: number) => boolean;
  }): AskedQuestion[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found: AskedQuestion[] = [];
    for (const row of this.#db
      .prepare("SELECT * FROM asked WHERE id < ? ORDER BY id DESC")
      .iterate(before) as Iterable<Row>) {
      if (!only(row.conversation)) continue;
      const { answer, note, saved, ...rest } = row;
      const all = `${row.text}\n${answer ?? ""}\n${note ?? ""}`.toLowerCase();
      if (!words.every((word) => all.includes(word))) continue;
      found.push({
        ...rest,
        ...(answer === null ? {} : { answer }),
        ...(note === null ? {} : { note }),
        saved: saved === 1,
      });
      if (found.length === count) break;
    }
    return found;
  }
}
