// Searching past conversations: a SQLite FTS5 index over what the person and the agents said (no tool output, which
// is large, noisy and the main way untrusted text would get in). The index is derived and can be deleted at any time:
// it is brought up to date from the conversations themselves before each search, reading only what is new since the
// last one. See docs/designs/athena-and-projects.md.
import { DatabaseSync } from "node:sqlite";
import type { FoundLine } from "@workstation/protocol";
import { queries, SNIPPET } from "../../base/shared/search-words.ts";
import { Meaning } from "../../computer/search/meaning.ts";
import { MeaningModel } from "../../computer/search/model.ts";
import { Pages } from "../../computer/search/pages.ts";
import { type Row, together, Vectors } from "../../computer/search/vectors.ts";

type TranscriptLine = {
  id: number;
  role: "user" | "assistant";
  text: string;
  at: number | undefined;
};

export type SearchHit = Omit<FoundLine, "title" | "project">;

/** How many entries are read from a conversation at a time while indexing. */
const BATCH = 200;

/** What was said, among the vectors. */
const SAID = "said";

export class SearchIndex {
  readonly #db: DatabaseSync;
  readonly #vectors: Vectors;
  /** Notes and documents, beside what was said. */
  readonly pages: Pages;
  /** The owner's switch for search by meaning. */
  readonly meaning: MeaningModel | undefined;
  #queue: Promise<unknown> = Promise.resolve();

  /** `meaning` is the folder of the table for search by meaning. */
  constructor(path: string, meaning?: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE VIRTUAL TABLE IF NOT EXISTS lines USING fts5(
        text, conversation UNINDEXED, entry UNINDEXED, role UNINDEXED, at UNINDEXED,
        tokenize = 'porter unicode61'
      );
      CREATE TABLE IF NOT EXISTS indexed (
        conversation INTEGER PRIMARY KEY, last_entry INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
    `);
    const table = meaning === undefined ? undefined : new Meaning(meaning);
    this.#vectors = new Vectors(this.#db, table);
    this.pages = new Pages(this.#db, this.#vectors);
    this.meaning =
      meaning === undefined || table === undefined
        ? undefined
        : new MeaningModel(meaning, table, () => this.#vectors.clear());
  }

  /**
   * Reads what is new in each conversation changed since it was last indexed. `read` gives a conversation's lines
   * after an entry, oldest first, up to a batch.
   */
  update(
    conversations: readonly { id: number; updatedAt: number }[],
    read: (
      id: number,
      after: number,
      limit: number,
    ) => Promise<readonly TranscriptLine[]>,
  ): Promise<void> {
    const run = this.#queue.then(async () => {
      const known = new Map(
        (
          this.#db
            .prepare("SELECT conversation, last_entry, updated_at FROM indexed")
            .all() as {
            conversation: number;
            last_entry: number;
            updated_at: number;
          }[]
        ).map((row) => [row.conversation, row]),
      );
      const insert = this.#db.prepare(
        "INSERT INTO lines (text, conversation, entry, role, at) VALUES (?, ?, ?, ?, ?)",
      );
      const mark = this.#db.prepare(
        "INSERT INTO indexed (conversation, last_entry, updated_at) VALUES (?, ?, ?) ON CONFLICT(conversation) DO UPDATE SET last_entry = excluded.last_entry, updated_at = excluded.updated_at",
      );
      for (const conversation of conversations) {
        const row = known.get(conversation.id);
        if (row !== undefined && row.updated_at >= conversation.updatedAt)
          continue;
        let after = row?.last_entry ?? 0;
        for (;;) {
          const lines = await read(conversation.id, after, BATCH);
          if (lines.length === 0) break;
          this.#db.exec("BEGIN");
          try {
            for (const line of lines)
              if (line.text !== "")
                insert.run(
                  line.text,
                  conversation.id,
                  line.id,
                  line.role,
                  line.at ?? null,
                );
            after = Math.max(after, ...lines.map((line) => line.id));
            mark.run(conversation.id, after, conversation.updatedAt);
            this.#db.exec("COMMIT");
          } catch (error) {
            this.#db.exec("ROLLBACK");
            throw error;
          }
          if (lines.length < BATCH) break;
        }
        mark.run(conversation.id, after, conversation.updatedAt);
      }
      const rows = this.#db.prepare(
        "SELECT rowid AS row, conversation AS place, text FROM lines WHERE rowid > ? ORDER BY rowid LIMIT 50",
      );
      await this.#vectors.fill(SAID, (after) =>
        (rows.all(after) as Row[]).map((row) => ({
          ...row,
          place: String(row.place),
        })),
      );
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  /**
   * The best matches for `query` among `allowed` conversations (all when undefined), best first: those with all its
   * words, those with some, and, once the owner switched it on, those about the same thing.
   */
  async search(
    query: string,
    allowed: ReadonlySet<number> | undefined,
    limit = 10,
    typing = false,
  ): Promise<SearchHit[]> {
    const asked = queries(query, typing);
    if (asked.length === 0) return [];
    const among = allowed === undefined ? null : JSON.stringify([...allowed]);
    const select = this.#db.prepare(
      "SELECT rowid FROM lines WHERE lines MATCH ? AND (? IS NULL OR conversation IN (SELECT value FROM json_each(?))) ORDER BY bm25(lines) LIMIT ?",
    );
    const byWords: number[] = [];
    for (const expression of asked)
      for (const { rowid } of select.all(expression, among, among, limit) as {
        rowid: number;
      }[])
        if (!byWords.includes(rowid)) byWords.push(rowid);
    const near = await this.#vectors.nearest(
      SAID,
      query,
      allowed && new Set([...allowed].map(String)),
      limit,
    );
    // A number reaches SQLite as a fraction, which FTS5 does not take for a row.
    const marked = this.#db.prepare(
      `SELECT ${SNIPPET("lines")} AS snippet FROM lines WHERE lines MATCH ? AND rowid = CAST(? AS INTEGER)`,
    );
    return together([byWords, near], (row) => row)
      .slice(0, limit)
      .flatMap((rowid) => {
        const row = this.#db
          .prepare(
            "SELECT conversation, entry, role, at, text FROM lines WHERE rowid = ?",
          )
          .get(rowid) as
          | {
              conversation: number;
              entry: number;
              role: "user" | "assistant";
              at: number | null;
              text: string;
            }
          | undefined;
        if (row === undefined) return [];
        const hit = asked
          .map((expression) => marked.get(expression, rowid))
          .find((found) => found !== undefined) as
          | { snippet: string }
          | undefined;
        return {
          conversationId: Number(row.conversation),
          entryId: Number(row.entry),
          role: row.role,
          at: row.at === null ? undefined : Number(row.at),
          snippet: (hit?.snippet ?? row.text.slice(0, 200))
            .replace(/\s+/g, " ")
            .trim(),
        };
      });
  }

  /** A line, with up to `each` before and after it, oldest first. */
  around(
    conversation: number,
    entry: number,
    each: number,
  ): { id: number; role: "user" | "assistant"; text: string }[] {
    const side = (compare: string, order: string, count: number) =>
      this.#db
        .prepare(
          `SELECT entry AS id, role, text FROM lines WHERE conversation = ? AND entry ${compare} ? ORDER BY entry ${order} LIMIT ?`,
        )
        .all(conversation, entry, count) as {
        id: number;
        role: "user" | "assistant";
        text: string;
      }[];
    return [
      ...side("<", "DESC", each).toReversed(),
      ...side(">=", "ASC", each + 1),
    ];
  }

  /** Each message to an agent since `since`, newest first. */
  said(
    since: number,
  ): { conversation: number; entry: number; text: string; at: number }[] {
    return this.#db
      .prepare(
        "SELECT conversation, entry, text, at FROM lines WHERE at >= ? AND role = 'user' ORDER BY at DESC LIMIT 5000",
      )
      .all(since) as {
      conversation: number;
      entry: number;
      text: string;
      at: number;
    }[];
  }

  /** What was said since `since`, oldest first per conversation, newest conversations first, up to `chars`. */
  recent(
    since: number,
    allowed: ReadonlySet<number>,
    chars: number,
  ): { conversationId: number; role: string; text: string; at: number }[] {
    const rows = (
      this.#db
        .prepare(
          "SELECT conversation, role, text, at FROM lines WHERE at >= ? ORDER BY at DESC LIMIT 2000",
        )
        .all(since) as {
        conversation: number;
        role: string;
        text: string;
        at: number;
      }[]
    ).filter((row) => allowed.has(Number(row.conversation)));
    const kept: typeof rows = [];
    let used = 0;
    for (const row of rows) {
      const text =
        row.text.length > 1500 ? `${row.text.slice(0, 1500)}…` : row.text;
      if (used + text.length > chars) break;
      used += text.length;
      kept.push({ ...row, text });
    }
    return kept
      .sort(
        (a, b) =>
          Number(a.conversation) - Number(b.conversation) ||
          Number(a.at) - Number(b.at),
      )
      .map((row) => ({
        conversationId: Number(row.conversation),
        role: row.role,
        text: row.text,
        at: Number(row.at),
      }));
  }

  /** Drops a deleted conversation's lines. */
  forget(conversationId: number): void {
    this.#vectors.drop(SAID, String(conversationId));
    this.#db
      .prepare("DELETE FROM lines WHERE conversation = ?")
      .run(conversationId);
    this.#db
      .prepare("DELETE FROM indexed WHERE conversation = ?")
      .run(conversationId);
  }

  close(): void {
    this.#db.close();
  }
}
