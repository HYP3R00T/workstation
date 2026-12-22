// Searching past conversations: a SQLite FTS5 index over what the person and the agents said (no tool output, which
// is large, noisy and the main way untrusted text would get in). The index is derived and can be deleted at any time:
// it is brought up to date from the conversations themselves before each search, reading only what is new since the
// last one. See docs/designs/athena-and-projects.md.
import { DatabaseSync } from "node:sqlite";
import type { FoundLine } from "@workstation/protocol";

type TranscriptLine = {
  id: number;
  role: "user" | "assistant";
  text: string;
  at: number | undefined;
};

export type SearchHit = Omit<FoundLine, "title" | "project">;

/** How many entries are read from a conversation at a time while indexing. */
const BATCH = 200;

/**
 * The words of a query as an FTS5 expression: each word quoted, so punctuation never breaks the syntax. While a person
 * is still `typing`, the last word also matches the words it begins.
 */
export function ftsQuery(
  query: string,
  any = false,
  typing = false,
): string | undefined {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((word) => word.length > 0)
    .slice(0, 12);
  if (words.length === 0) return undefined;
  return words
    .map((word, at) =>
      typing && at === words.length - 1
        ? `("${word}" OR "${word}"*)`
        : `"${word}"`,
    )
    .join(any ? " OR " : typing ? " AND " : " ");
}

export class SearchIndex {
  readonly #db: DatabaseSync;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(path: string) {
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
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  /** The best matches for `query` among `allowed` conversations (all when undefined), best first. */
  search(
    query: string,
    allowed: ReadonlySet<number> | undefined,
    limit = 10,
    typing = false,
  ): SearchHit[] {
    const select = this.#db.prepare(
      "SELECT conversation, entry, role, at, snippet(lines, 0, '«', '»', '…', 24) AS snippet FROM lines WHERE lines MATCH ? AND (? IS NULL OR conversation IN (SELECT value FROM json_each(?))) ORDER BY bm25(lines) LIMIT ?",
    );
    const among = allowed === undefined ? null : JSON.stringify([...allowed]);
    const find = (expression: string) =>
      (
        select.all(expression, among, among, limit) as {
          conversation: number;
          entry: number;
          role: "user" | "assistant";
          at: number | null;
          snippet: string;
        }[]
      ).map(
        (row): SearchHit => ({
          conversationId: Number(row.conversation),
          entryId: Number(row.entry),
          role: row.role,
          at: row.at === null ? undefined : Number(row.at),
          snippet: row.snippet.replace(/\s+/g, " ").trim(),
        }),
      );
    const all = ftsQuery(query, false, typing);
    if (all === undefined) return [];
    const hits = find(all);
    if (hits.length > 0) return hits;
    const any = ftsQuery(query, true, typing);
    return any === undefined || any === all ? [] : find(any);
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
