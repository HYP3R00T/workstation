// One row for each answer: which conversation and project it was in, what it ran with, what it did and what it cost.
// Numbers and names only, never a word of the conversation. It lies in the record's file (run-record.ts), out of agents'
// reach, and stays when the conversation is deleted. See docs/develop/answers-and-history.md.
import type { DatabaseSync } from "node:sqlite";
import {
  accountNotRecorded,
  baseProvider,
  type Usage,
} from "@workstation/protocol";
import type { Logger } from "../logging/logger.ts";

/** How many answers it keeps: more than ten years at 25 a day. The oldest go first, some at once. */
const MOST = 100_000;
const SPARE = 1000;
/** A helper's file is known this long, and what a helper spent before that is never counted. */
const HELPERS_MS = 2 * 365 * 24 * 60 * 60_000;

/** One part of the instructions an answer ran with. Its text is in the history under the same hash. */
export type AnswerPart = { part: string; hash: string; size: number };

export type AnswerRow = {
  /** When it ended, and how long it took. */
  at: number;
  ms?: number;
  conversation: number;
  /** Its first and last entry in the conversation store. */
  entries?: [first: number, last: number];
  /** The project it was in then, and its name then. */
  project?: string;
  projectName?: string;
  role: "athena" | "coordinator" | "worker" | "helper" | "plain";
  /** The conversation that started this one. */
  parent?: number;
  /** Who asked for it. */
  asked?: string;
  /** The schedule that did, by its id. */
  schedule?: string;
  /** The agent the conversation had become. */
  agent?: string;
  /** The `provider/model` it was set to, and how hard it was to think. */
  model?: string;
  thinking?: string;
  /** The Workstation that ran it. */
  version: string;
  outcome: "answered" | "stopped" | "failed";
  /** The kind of failure, in one word. */
  failure?: string;
  /** All it spent, its helpers inside Claude Code included. */
  spent: Usage;
  /** The same by model. */
  models: Record<string, Usage>;
  /** Tokens by model and by the account they were spent on; "" where that is not known. Absent from older answers. */
  accounts?: Record<string, Record<string, number>>;
  /** What of it those helpers spent, by model. */
  helpers?: Record<string, Usage>;
  /** How often a model was asked, and each tool called, with how many of the calls failed. */
  steps: number;
  tools: Record<string, { calls: number; failed: number }>;
  /** The skills it read and the agents it started, by name. */
  skills?: string[];
  agents?: string[];
  instructions?: AnswerPart[];
};

/** What one helper's saved session has spent by model, as far as it was counted. */
type HelperFile = {
  path: string;
  size: number;
  models: Record<string, Usage>;
};

type KnownConversation = {
  conversation: number;
  project?: string;
  projectName?: string;
};

type Stored = {
  at: number;
  conversation: number;
  project: string | null;
  project_name: string | null;
  role: AnswerRow["role"];
  model: string | null;
  version: string;
  outcome: AnswerRow["outcome"];
  tokens: number;
  cost: number;
  more: string;
};

/** What an answer spent on one model with one account. */
export type AnswerSpent = {
  /** Under the provider's own id, whichever of its accounts it was; "" for one that is not known. */
  model: string;
  account: string;
  tokens: number;
};

/** The same of a model whose account was not written down. */
export const accountless = (model: string, tokens: number): AnswerSpent => {
  const provider = baseProvider(model.split("/", 1)[0] ?? "");
  return {
    model: ofProvider(model),
    account: provider === "" ? "" : accountNotRecorded(provider),
    tokens,
  };
};

/** What an answer spent beyond its models, such as on a small question of a tool's own: it was written down without a model. */
function unnamed(tokens: number, spent: readonly AnswerSpent[]): AnswerSpent[] {
  const left = spent.reduce((rest, part) => rest - part.tokens, tokens);
  return left > 0 ? [accountless("", left)] : [];
}

const ofProvider = (model: string) => {
  const slash = model.indexOf("/");
  return slash < 0
    ? model
    : `${baseProvider(model.slice(0, slash))}${model.slice(slash)}`;
};

/** What the Activity page needs of an answer. */
export type AnswerLine = Pick<
  AnswerRow,
  | "at"
  | "ms"
  | "conversation"
  | "parent"
  | "asked"
  | "schedule"
  | "failure"
  | "tools"
> & {
  id: number;
  project: string | undefined;
  projectName: string | undefined;
  role: AnswerRow["role"];
  outcome: AnswerRow["outcome"];
  parts: AnswerSpent[];
  tokens: number;
};

export class Answers {
  readonly #db: DatabaseSync;
  readonly #log: Logger | undefined;
  readonly #most: number;
  /** When this computer began to write answers down and to count helpers. */
  readonly since: number;

  constructor(db: DatabaseSync, log?: Logger, most = MOST) {
    this.#db = db;
    this.#log = log;
    this.#most = most;
    db.exec(`
      CREATE TABLE IF NOT EXISTS answers (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, conversation INTEGER NOT NULL, project TEXT,
        project_name TEXT, role TEXT NOT NULL, model TEXT, version TEXT NOT NULL, outcome TEXT NOT NULL,
        tokens INTEGER NOT NULL, cost REAL NOT NULL, more TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS answers_at ON answers (at);
      CREATE INDEX IF NOT EXISTS answers_in ON answers (conversation, at);
      CREATE TABLE IF NOT EXISTS conversations (
        conversation INTEGER PRIMARY KEY, project TEXT, project_name TEXT, deleted INTEGER
      );
      CREATE TABLE IF NOT EXISTS helpers (
        path TEXT PRIMARY KEY, size INTEGER NOT NULL, at INTEGER NOT NULL, models TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS began (what TEXT PRIMARY KEY, at INTEGER NOT NULL);
    `);
    db.prepare("INSERT OR IGNORE INTO began VALUES ('answers', ?)").run(
      Date.now(),
    );
    this.since = Number(
      db.prepare("SELECT at FROM began WHERE what = 'answers'").get()?.at,
    );
  }

  /** Never fails what it is about: a full disk is in the log. */
  #try(work: () => void): void {
    try {
      work();
    } catch (error) {
      this.#log?.error("could not write down an answer", { error });
    }
  }

  add(row: AnswerRow): void {
    const { at, conversation, project, projectName, ...rest } = row;
    const { role, model, version, outcome, ...more } = rest;
    this.#try(() => {
      const { lastInsertRowid } = this.#db
        .prepare(
          `INSERT INTO answers (at, conversation, project, project_name, role, model, version, outcome, tokens, cost, more)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          at,
          conversation,
          project ?? null,
          projectName ?? null,
          role,
          model ?? null,
          version,
          outcome,
          row.spent.totalTokens,
          row.spent.cost,
          JSON.stringify(more),
        );
      const newest = Number(lastInsertRowid);
      if (newest % SPARE === 0 || this.#most < SPARE)
        this.#db
          .prepare("DELETE FROM answers WHERE id <= ?")
          .run(newest - this.#most);
    });
  }

  /** The newest answers, newest first. */
  list(count: number): AnswerRow[] {
    const rows = this.#db
      .prepare("SELECT * FROM answers ORDER BY id DESC LIMIT ?")
      .all(count) as Stored[];
    return rows.map((row) => ({
      ...(JSON.parse(row.more) as Omit<AnswerRow, "at" | "conversation">),
      at: row.at,
      conversation: row.conversation,
      ...(row.project === null ? {} : { project: row.project }),
      ...(row.project_name === null ? {} : { projectName: row.project_name }),
      role: row.role,
      ...(row.model === null ? {} : { model: row.model }),
      version: row.version,
      outcome: row.outcome,
    }));
  }

  /** The answers that ended in this time, newest first. */
  between(from: number, to: number): AnswerLine[] {
    return this.#lines(
      "at >= ? AND at < ? ORDER BY at DESC, id DESC",
      from,
      to,
    );
  }

  one(id: number): AnswerLine | undefined {
    return this.#lines("id = ?", id)[0];
  }

  #lines(where: string, ...values: number[]): AnswerLine[] {
    const rows = this.#db
      .prepare(
        `SELECT id, at, conversation, project, project_name, role, model, outcome, tokens,
           json_extract(more, '$.ms', '$.parent', '$.asked', '$.failure', '$.models', '$.tools',
             '$.accounts', '$.schedule') AS more
         FROM answers WHERE ${where}`,
      )
      .all(...values) as (Stored & { id: number })[];
    return rows.map((row) => {
      const [ms, parent, asked, failure, models, tools, accounts, schedule] =
        JSON.parse(row.more) as [
          number | null,
          number | null,
          string | null,
          string | null,
          Record<string, Usage> | null,
          AnswerRow["tools"] | null,
          AnswerRow["accounts"] | null,
          string | null,
        ];
      const spent = Object.entries(models ?? {}).flatMap(
        ([model, { totalTokens }]) => {
          const unknown = accountless(model, totalTokens);
          const known = Object.entries(accounts?.[model] ?? {});
          return known.length === 0
            ? [unknown]
            : known.map(([account, tokens]) => ({
                model: unknown.model,
                account: account || unknown.account,
                tokens,
              }));
        },
      );
      return {
        id: row.id,
        at: row.at,
        conversation: row.conversation,
        role: row.role,
        outcome: row.outcome,
        tokens: row.tokens,
        tools: tools ?? {},
        project: row.project ?? undefined,
        projectName: row.project_name ?? undefined,
        parts:
          spent.length === 0 && row.model !== null
            ? [accountless(row.model, row.tokens)]
            : [...spent, ...unnamed(row.tokens, spent)],
        ...(ms === null ? {} : { ms }),
        ...(parent === null ? {} : { parent }),
        ...(asked === null ? {} : { asked }),
        ...(schedule === null ? {} : { schedule }),
        ...(failure === null ? {} : { failure }),
      };
    });
  }

  /** What each project's answers have spent since then, in tokens. */
  spentSince(at: number): Record<string, number> {
    const rows = this.#db
      .prepare(
        `SELECT project, SUM(tokens) AS tokens FROM answers
         WHERE at >= ? AND project IS NOT NULL GROUP BY project`,
      )
      .all(at) as { project: string; tokens: number }[];
    return Object.fromEntries(rows.map((row) => [row.project, row.tokens]));
  }

  /** Which project each conversation is in. One that is no longer named keeps the last it had, and is marked deleted. */
  know(all: readonly KnownConversation[]): void {
    this.#try(() => {
      const had = new Map(
        (
          this.#db
            .prepare("SELECT * FROM conversations WHERE deleted IS NULL")
            .all() as {
            conversation: number;
            project: string | null;
            project_name: string | null;
          }[]
        ).map((row) => [row.conversation, row]),
      );
      const put = this.#db.prepare(
        "INSERT OR REPLACE INTO conversations VALUES (?, ?, ?, NULL)",
      );
      const gone = this.#db.prepare(
        "UPDATE conversations SET deleted = ? WHERE conversation = ?",
      );
      this.#db.exec("BEGIN");
      try {
        for (const { conversation, project, projectName } of all) {
          const row = had.get(conversation);
          had.delete(conversation);
          const now = [project ?? null, projectName ?? null] as const;
          if (row?.project !== now[0] || row.project_name !== now[1])
            put.run(conversation, ...now);
        }
        for (const conversation of had.keys())
          gone.run(Date.now(), conversation);
        this.#db.exec("COMMIT");
      } catch (error) {
        this.#db.exec("ROLLBACK");
        throw error;
      }
    });
  }

  /** The project a conversation is in, or was in when it was deleted. */
  known(
    conversation: number,
  ): (KnownConversation & { deleted?: number }) | undefined {
    const row = this.#db
      .prepare("SELECT * FROM conversations WHERE conversation = ?")
      .get(conversation) as
      | {
          project: string | null;
          project_name: string | null;
          deleted: number | null;
        }
      | undefined;
    if (row === undefined) return undefined;
    return {
      conversation,
      ...(row.project === null ? {} : { project: row.project }),
      ...(row.project_name === null ? {} : { projectName: row.project_name }),
      ...(row.deleted === null ? {} : { deleted: row.deleted }),
    };
  }

  // Helpers inside Claude Code.

  /** What helpers spent before this is never counted. */
  get helpersFrom(): number {
    return Math.max(this.since, Date.now() - HELPERS_MS);
  }

  /** Whether any helper was counted yet. */
  get helped(): boolean {
    return (
      this.#db.prepare("SELECT 1 FROM helpers LIMIT 1").get() !== undefined
    );
  }

  helper(path: string): HelperFile | undefined {
    const row = this.#db
      .prepare("SELECT size, models FROM helpers WHERE path = ?")
      .get(path) as { size: number; models: string } | undefined;
    return row === undefined
      ? undefined
      : { path, size: row.size, models: JSON.parse(row.models) };
  }

  counted(files: readonly HelperFile[]): void {
    this.#try(() => {
      const put = this.#db.prepare(
        "INSERT OR REPLACE INTO helpers VALUES (?, ?, ?, ?)",
      );
      for (const { path, size, models } of files)
        put.run(path, size, Date.now(), JSON.stringify(models));
      this.#db
        .prepare("DELETE FROM helpers WHERE at < ?")
        .run(Date.now() - HELPERS_MS);
    });
  }
}
