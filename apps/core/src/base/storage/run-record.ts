// The record: what agents, hooks, widgets and studios ran, and each yes or change of the owner's that let them. It is only
// ever added to, and lies in Core's own folder, which the fence keeps from agents and their commands.
import { existsSync, renameSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type {
  CoreReport,
  RecordEntry,
  RecordPage,
} from "@workstation/protocol";
import type { Logger } from "../logging/logger.ts";
import { given } from "../shared/given.ts";
import { queries } from "../shared/search-words.ts";
import { Answers } from "./answers.ts";
import { Asked } from "./asked.ts";

/** How many lines it keeps, and how many go at once beyond that. */
const MOST = 200_000;
const SPARE = 10_000;
/** The longest text of one line. What ran is in its conversation whole. */
const TEXT = 16_000;
/** The longest reason, and how many warnings of Core's own it keeps. */
const WHY = 3000;
const WARNINGS = 5000;
/** A step that worked this soon after a failed one of the same tool may have been the way past it. */
const SOON = 60 * 60_000;
/** An answer is seen to begin a moment late, so a step of this much earlier is still its own. */
export const BESIDE = 20;
const DAY = 24 * 60 * 60_000;

export type Recorded = Omit<RecordEntry, "id" | "at" | "times" | "yes"> & {
  at?: number;
  /** The call it was, or that the owner was asked about: a yes and what ran after it have the same. */
  call?: string;
  /** What a standing yes is to, such as a tool's file: what runs by it names the same. */
  subject?: string | undefined;
};

type Row = {
  id: number;
  at: number;
  kind: RecordEntry["kind"];
  who: string;
  asked: string | null;
  conversation: number | null;
  tool: string | null;
  text: string;
  outcome: RecordEntry["outcome"] | null;
  times: number;
  call: string | null;
  subject: string | null;
  why: string | null;
  held_by: string | null;
  helper: string | null;
};

export type Warning = Pick<CoreReport, "at" | "kind" | "message"> & {
  conversationId?: number | undefined;
  extension?: string | undefined;
};
/** Which lines: those that failed, were refused or were cut off, or only those something held back. */
export type Trouble = "failed" | "refused";
const TROUBLE: Record<Trouble, string> = {
  failed:
    "kind = 'ran' AND (outcome IN ('failed', 'stopped', 'refused') OR held_by IS NOT NULL) AND ",
  refused: "kind = 'ran' AND (outcome = 'refused' OR held_by IS NOT NULL) AND ",
};

const cut = (text: string, most = TEXT) =>
  text.length <= most
    ? text
    : `${text.slice(0, most / 2)}\n… ${(text.length - most).toLocaleString("en")} more characters …\n${text.slice(-most / 2)}`;

export class RunRecord {
  readonly #db: DatabaseSync;
  readonly #log: Logger | undefined;
  readonly #most: number;
  #count: number;
  /** Each answer in numbers, in the same file. */
  readonly answers: Answers;
  /** Each question to the owner, there too. */
  readonly asked: Asked;

  /** Kept in `file`, or in memory only without one. One that cannot be read is put aside, never deleted. */
  static open(file: string | undefined, log?: Logger): RunRecord {
    try {
      return new RunRecord(file, log);
    } catch (error) {
      if (file === undefined) throw error;
      const aside = `${file}.unreadable-${Date.now()}`;
      log?.error(`could not read the record; it is kept as ${aside}`, {
        error,
      });
      for (const end of ["", "-wal", "-shm"])
        if (existsSync(`${file}${end}`))
          renameSync(`${file}${end}`, `${aside}${end}`);
      return new RunRecord(file, log);
    }
  }

  constructor(file?: string, log?: Logger, most = MOST) {
    this.#log = log;
    this.#most = most;
    this.#db = new DatabaseSync(file ?? ":memory:");
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS record (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, asked TEXT,
        conversation INTEGER, tool TEXT, text TEXT NOT NULL, outcome TEXT, times INTEGER NOT NULL DEFAULT 1,
        call TEXT, subject TEXT
      );
      CREATE INDEX IF NOT EXISTS record_call ON record (call) WHERE call IS NOT NULL;
      CREATE INDEX IF NOT EXISTS record_subject ON record (subject, id) WHERE subject IS NOT NULL;
      CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(
        who, asked, tool, text, outcome, content = 'record', content_rowid = 'id', tokenize = 'porter unicode61'
      );
      CREATE TRIGGER IF NOT EXISTS record_in AFTER INSERT ON record BEGIN
        INSERT INTO words (rowid, who, asked, tool, text, outcome)
        VALUES (new.id, new.who, new.asked, new.tool, new.text, new.outcome);
      END;
      CREATE TRIGGER IF NOT EXISTS record_out AFTER DELETE ON record BEGIN
        INSERT INTO words (words, rowid, who, asked, tool, text, outcome)
        VALUES ('delete', old.id, old.who, old.asked, old.tool, old.text, old.outcome);
      END;
    `);
    const columns = this.#db.prepare("PRAGMA table_info(record)").all();
    for (const name of ["why", "held_by", "helper"])
      if (!columns.some((column) => column.name === name))
        this.#db.exec(`ALTER TABLE record ADD COLUMN ${name} TEXT`);
    this.#db.exec(`
      CREATE INDEX IF NOT EXISTS record_at ON record (at);
      CREATE INDEX IF NOT EXISTS record_done ON record (conversation, tool, id) WHERE outcome = 'done';
      CREATE TABLE IF NOT EXISTS warnings (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL,
        conversation INTEGER, extension TEXT
      );
    `);
    this.#count = Number(
      this.#db.prepare("SELECT count(*) AS n FROM record").get()?.n,
    );
    this.asked = new Asked(this.#db, log);
    this.answers = new Answers(this.#db, log);
  }

  /** Never fails what it is about: a full disk is in the log. */
  add(line: Recorded): void {
    try {
      this.#insert(line);
    } catch (error) {
      this.#log?.error("could not write the record", { error });
    }
  }

  #insert(line: Recorded): void {
    const { kind, who, tool, outcome, subject, conversationId } = line;
    this.#db
      .prepare(
        `INSERT INTO record (at, kind, who, asked, conversation, tool, text, outcome, call, subject, why, held_by, helper)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        line.at ?? Date.now(),
        kind,
        who,
        line.asked ?? null,
        conversationId ?? null,
        tool ?? null,
        cut(line.text),
        outcome ?? null,
        line.call ?? null,
        subject ?? null,
        line.why === undefined ? null : cut(line.why, WHY),
        line.heldBy ?? null,
        line.helper ?? null,
      );
    this.#count++;
    if (this.#count > this.#most) this.#trim();
  }

  /** What runs by itself, over and over: the same again within a day adds to its line instead of making one. */
  again(line: Recorded & { subject: string }): void {
    const at = line.at ?? Date.now();
    const last = this.#db
      .prepare(
        "SELECT * FROM record WHERE subject = ? AND kind = 'ran' ORDER BY id DESC LIMIT 1",
      )
      .get(line.subject) as Row | undefined;
    if (
      last !== undefined &&
      last.text === cut(line.text) &&
      last.outcome === (line.outcome ?? null) &&
      at - last.at < DAY &&
      this.#yesOf(last)?.id === this.#yes(line.subject)?.id
    )
      this.#db
        .prepare("UPDATE record SET times = times + 1 WHERE id = ?")
        .run(last.id);
    else this.add(line);
  }

  /** The newest lines first, those with all these words, older than `before`. */
  find({
    query = "",
    before,
    count = 50,
    in: only,
    trouble,
  }: {
    query?: string | undefined;
    before?: number | undefined;
    count?: number;
    /** Only these conversations. */
    in?: (id: number) => boolean;
    trouble?: Trouble | undefined;
  }): RecordPage {
    const words = queries(query, true)[0];
    const entries: RecordEntry[] = [];
    let from = before ?? Number.MAX_SAFE_INTEGER;
    for (;;) {
      const params: SQLInputValue[] =
        words === undefined ? [from, 500] : [words, from, 500];
      const rows = this.#db
        .prepare(
          `SELECT * FROM record WHERE ${words === undefined ? "" : "id IN (SELECT rowid FROM words WHERE words MATCH ?) AND "}${trouble === undefined ? "" : TROUBLE[trouble]}
           id < ? ORDER BY id DESC LIMIT ?`,
        )
        .all(...params) as Row[];
      for (const row of rows) {
        from = row.id;
        if (
          only !== undefined &&
          (row.conversation === null || !only(row.conversation))
        )
          continue;
        if (entries.length === count) return { entries, more: true };
        entries.push(this.#entry(row));
      }
      if (rows.length < 500) return { entries, more: false };
    }
  }

  /** What a conversation ran in this time and what was agreed to there, oldest first. */
  during(
    conversation: number,
    from: number,
    to: number,
    count: number,
  ): RecordPage {
    const rows = this.#db
      .prepare(
        "SELECT * FROM record WHERE conversation = ? AND at >= ? AND at <= ? ORDER BY at, id LIMIT ?",
      )
      .all(conversation, from, to, count + 1) as Row[];
    return {
      entries: rows.slice(0, count).map((row) => this.#entry(row)),
      more: rows.length > count,
    };
  }

  /** Where and when the lines with all these words were written, in this time. */
  places(
    query: string,
    from: number,
    to: number,
  ): { conversation: number; at: number }[] {
    const words = queries(query, true)[0];
    if (words === undefined) return [];
    return this.#db
      .prepare(
        "SELECT conversation, at FROM record WHERE id IN (SELECT rowid FROM words WHERE words MATCH ?) AND at >= ? AND at < ? AND conversation IS NOT NULL",
      )
      .all(words, from, to) as { conversation: number; at: number }[];
  }

  /** The lines of this time that belong to no answer that was written down, newest first. */
  apart({
    from,
    to,
    count,
    query,
    failed = false,
    agreed = false,
    in: only,
  }: {
    from: number;
    to: number;
    count: number;
    query?: string | undefined;
    /** Only what went wrong. */
    failed?: boolean;
    /** Only the owner's yes and no. */
    agreed?: boolean;
    /** Only those of these conversations. */
    in?: readonly number[] | undefined;
  }): RecordPage {
    const words = query === undefined ? undefined : queries(query, true)[0];
    const values: SQLInputValue[] = [from, to];
    let where = "at >= ? AND at < ?";
    if (words !== undefined) {
      where += " AND id IN (SELECT rowid FROM words WHERE words MATCH ?)";
      values.push(words);
    }
    if (only !== undefined) {
      where += " AND conversation IN (SELECT value FROM json_each(?))";
      values.push(JSON.stringify(only));
    }
    if (agreed) where += " AND kind <> 'ran'";
    const rows = this.#db
      .prepare(
        `SELECT * FROM record WHERE ${failed ? TROUBLE.failed : ""}${where}
         AND NOT EXISTS (
           SELECT 1 FROM answers WHERE answers.conversation = record.conversation AND answers.at >= record.at
           AND answers.at - coalesce(json_extract(answers.more, '$.ms'), 0) - ${BESIDE} <= record.at
         ) ORDER BY at DESC, id DESC LIMIT ?`,
      )
      .all(...values, count + 1) as Row[];
    return {
      entries: rows.slice(0, count).map((row) => this.#entry(row)),
      more: rows.length > count,
    };
  }

  /** The next call of the same tool there that worked soon after: perhaps the way past what went wrong. */
  workedAfter({
    id,
    at,
    conversationId,
    tool,
  }: RecordEntry): { at: number; text: string } | undefined {
    if (conversationId === undefined || tool === undefined) return undefined;
    return this.#db
      .prepare(
        "SELECT at, text FROM record WHERE conversation = ? AND tool = ? AND outcome = 'done' AND held_by IS NULL AND id > ? AND at < ? ORDER BY id LIMIT 1",
      )
      .get(conversationId, tool, id, at + SOON) as
      | { at: number; text: string }
      | undefined;
  }

  /** Which of these tools a conversation used. */
  usedTools(conversation: number, tools: readonly string[]): string[] {
    const used = this.#db.prepare(
      "SELECT 1 FROM record WHERE conversation = ? AND tool = ? AND outcome = 'done' LIMIT 1",
    );
    return tools.filter((tool) => used.get(conversation, tool) !== undefined);
  }

  /** How the steps with one tool began that a conversation took, each beginning once. */
  usedWith(conversation: number, tool: string): string[] {
    return this.#db
      .prepare(
        "SELECT DISTINCT substr(text, 1, 120) AS began FROM record WHERE conversation = ? AND tool = ? AND outcome = 'done'",
      )
      .all(conversation, tool)
      .map(({ began }) => String(began));
  }

  /** How often each tool was called since then and how that ended, by conversation. */
  tally(since: number): {
    conversation: number;
    tool: string;
    outcome: string;
    heldBy: string | null;
    calls: number;
  }[] {
    return this.#db
      .prepare(
        "SELECT conversation, tool, outcome, held_by AS heldBy, count(*) AS calls FROM record WHERE at >= ? AND kind = 'ran' AND conversation IS NOT NULL AND tool IS NOT NULL GROUP BY 1, 2, 3, 4",
      )
      .all(since) as ReturnType<RunRecord["tally"]>;
  }

  /** A failure Core handled by itself, kept after a restart and after the owner cleared it from view. */
  warn({ at, kind, message, conversationId, extension }: Warning): void {
    try {
      const { lastInsertRowid } = this.#db
        .prepare(
          "INSERT INTO warnings (at, kind, message, conversation, extension) VALUES (?, ?, ?, ?, ?)",
        )
        .run(at, kind, message, conversationId ?? null, extension ?? null);
      this.#db
        .prepare("DELETE FROM warnings WHERE id <= ?")
        .run(Number(lastInsertRowid) - WARNINGS);
    } catch (error) {
      this.#log?.error("could not write down a warning", { error });
    }
  }

  /** The newest warnings, newest first. */
  warnings(): Warning[] {
    return this.#db
      .prepare(
        "SELECT at, kind, message, conversation AS conversationId, extension FROM warnings ORDER BY id DESC LIMIT 500",
      )
      .all()
      .map(
        (row) =>
          Object.fromEntries(
            Object.entries(row).filter(([, value]) => value !== null),
          ) as Warning,
      );
  }

  /** The calls of agents that failed since then, newest first; those of helpers inside Claude Code apart. */
  failed(
    since: number,
  ): { conversation: number; tool: string; text: string; at: number }[] {
    return this.#db
      .prepare(
        "SELECT conversation, tool, text, at FROM record WHERE at >= ? AND kind = 'ran' AND outcome = 'failed' AND helper IS NULL AND conversation IS NOT NULL AND tool IS NOT NULL ORDER BY id DESC LIMIT 5000",
      )
      .all(since) as {
      conversation: number;
      tool: string;
      text: string;
      at: number;
    }[];
  }

  close(): void {
    this.#db.close();
  }

  #entry(row: Row): RecordEntry {
    const yes = row.kind === "ran" ? this.#yesOf(row) : undefined;
    const { id, at, kind, who, text, times } = row;
    return {
      id,
      at,
      kind,
      who,
      text,
      ...given({
        asked: row.asked ?? undefined,
        conversationId: row.conversation ?? undefined,
        tool: row.tool ?? undefined,
        outcome: row.outcome ?? undefined,
        why: row.why ?? undefined,
        heldBy: row.held_by ?? undefined,
        helper: row.helper ?? undefined,
        times: times > 1 ? times : undefined,
        yes:
          yes ??
          // Agreed to before there was a record.
          (kind === "ran" && row.subject !== null ? {} : undefined),
      }),
    };
  }

  /** The yes that let it run: to this very call, else the one that stood then. */
  #yesOf({
    id,
    call,
    conversation,
    subject,
  }: Row): Required<NonNullable<RecordEntry["yes"]>> | undefined {
    const asked =
      call === null
        ? undefined
        : this.#db
            .prepare(
              "SELECT id, at, text FROM record WHERE call = ? AND conversation IS ? AND kind = 'yes' AND id < ? ORDER BY id DESC LIMIT 1",
            )
            .get(call, conversation, id);
    const found =
      asked ?? (subject === null ? undefined : this.#yes(subject, id));
    return found as Required<NonNullable<RecordEntry["yes"]>> | undefined;
  }

  #yes(subject: string, before = Number.MAX_SAFE_INTEGER) {
    return this.#db
      .prepare(
        "SELECT id, at, text FROM record WHERE subject = ? AND kind = 'yes' AND id < ? ORDER BY id DESC LIMIT 1",
      )
      .get(subject, before) as
      | { id: number; at: number; text: string }
      | undefined;
  }

  /** The oldest go from whoever fills it most, so that no agent can push out what others did, or a yes. */
  #trim(): void {
    const { by } = this.#db
      .prepare(
        "SELECT coalesce(conversation, who) AS by FROM record WHERE kind = 'ran' GROUP BY by ORDER BY count(*) DESC LIMIT 1",
      )
      .get() as { by: string | number };
    const spare = Math.max(1, Math.min(SPARE, Math.floor(this.#most / 20)));
    this.#db
      .prepare(
        "DELETE FROM record WHERE id IN (SELECT id FROM record WHERE kind = 'ran' AND coalesce(conversation, who) = ? ORDER BY id LIMIT ?)",
      )
      .run(by, spare);
    this.#count = Number(
      this.#db.prepare("SELECT count(*) AS n FROM record").get()?.n,
    );
  }
}
