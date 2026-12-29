// Notes and documents in the search index: what the coordinators keep, and the text files of a project's folders. A
// file is read again when it changed, and leaves the index with its file. Code is not here: agents have grep for that.
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { queries, SNIPPET } from "../../base/shared/search-words.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { type Row, together, type Vectors } from "./vectors.ts";

export type PagePlace = { path: string; line: number; snippet: string };

const SOURCE = "pages";
export const TEXT = /\.(md|mdx|markdown|txt|rst|org|adoc)$/i;
/** What is made or fetched, never written for a reader here. */
const NOT_HERE =
  /^(\..*|node_modules|vendor|dist|build|out|target|coverage|venv|__pycache__)$/;
const MOST_FILES = 2000;
const MOST_FOLDERS = 3000;
const MOST_BYTES = 400_000;
const PASSAGE = 1200;

/** The text files in a folder and below, without links. */
export async function textsIn(folder: string): Promise<string[]> {
  const found: string[] = [];
  const open = [folder];
  for (let seen = 0; open.length > 0 && seen < MOST_FOLDERS; seen++) {
    const at = open.shift() as string;
    for (const entry of await readdir(at, { withFileTypes: true }).catch(
      () => [],
    )) {
      if (entry.isDirectory()) {
        if (!NOT_HERE.test(entry.name)) open.push(join(at, entry.name));
      } else if (entry.isFile() && TEXT.test(entry.name))
        found.push(join(at, entry.name));
      if (found.length >= MOST_FILES) return found;
    }
  }
  return found;
}

/** A document in passages, each with the line it starts on: at headings, and where one grows long. */
export function passagesOf(text: string): { line: number; text: string }[] {
  const passages: { line: number; text: string }[] = [];
  let now = { line: 1, text: "" };
  for (const [at, line] of text.split("\n").entries()) {
    if (
      now.text.trim() !== "" &&
      (/^#{1,6} /.test(line) || now.text.length + line.length > PASSAGE)
    ) {
      passages.push(now);
      now = { line: at + 1, text: "" };
    }
    if (now.text === "") now.line = at + 1;
    if (now.text !== "" || line.trim() !== "") now.text += `${line}\n`;
  }
  if (now.text.trim() !== "") passages.push(now);
  return passages;
}

export class Pages {
  readonly #db: DatabaseSync;
  readonly #vectors: Vectors;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(db: DatabaseSync, vectors: Vectors) {
    this.#db = db;
    this.#vectors = vectors;
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS pages USING fts5(
        text, path UNINDEXED, line UNINDEXED, tokenize = 'porter unicode61'
      );
      CREATE TABLE IF NOT EXISTS page_files (path TEXT PRIMARY KEY, changed REAL NOT NULL);
    `);
  }

  /** The best passages for `query` in `files`, which are read first where they changed. */
  async search(
    query: string,
    files: readonly string[],
    limit: number,
    typing = false,
  ): Promise<PagePlace[]> {
    const read = this.#queue.then(() => this.#read(files));
    this.#queue = read.catch(() => {});
    await read;
    const among = JSON.stringify(files);
    const byWords: number[] = [];
    const select = this.#db.prepare(
      "SELECT rowid FROM pages WHERE pages MATCH ? AND path IN (SELECT value FROM json_each(?)) ORDER BY bm25(pages) LIMIT ?",
    );
    const asked = queries(query, typing);
    for (const expression of asked)
      for (const { rowid } of select.all(expression, among, limit) as {
        rowid: number;
      }[])
        if (!byWords.includes(rowid)) byWords.push(rowid);
    const near = await this.#vectors.nearest(
      SOURCE,
      query,
      new Set(files),
      limit,
    );
    // A number reaches SQLite as a fraction, which FTS5 does not take for a row.
    const marked = this.#db.prepare(
      `SELECT ${SNIPPET("pages")} AS snippet FROM pages WHERE pages MATCH ? AND rowid = CAST(? AS INTEGER)`,
    );
    return together([byWords, near], (row) => row)
      .slice(0, limit)
      .map((row) => {
        const { path, line, text } = this.#db
          .prepare("SELECT path, line, text FROM pages WHERE rowid = ?")
          .get(row) as { path: string; line: number; text: string };
        const hit = asked
          .map((expression) => marked.get(expression, row))
          .find((found) => found !== undefined) as
          | { snippet: string }
          | undefined;
        return {
          path,
          line,
          snippet: (hit?.snippet ?? text.slice(0, 200))
            .replace(/\s+/g, " ")
            .trim(),
        };
      });
  }

  async #read(files: readonly string[]): Promise<void> {
    const known = this.#db.prepare(
      "SELECT changed FROM page_files WHERE path = ?",
    );
    const note = this.#db.prepare(
      "INSERT INTO page_files (path, changed) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET changed = excluded.changed",
    );
    // Rows keep growing, so that new ones come after those with vectors.
    const top = this.#db.prepare(
      "SELECT max(coalesce((SELECT max(rowid) FROM pages), 0), coalesce((SELECT max(row) FROM vectors WHERE source = 'pages'), 0)) AS row",
    );
    const insert = this.#db.prepare(
      "INSERT INTO pages (rowid, text, path, line) VALUES (?, ?, ?, ?)",
    );
    for (const path of files) {
      const info = await stat(path).catch(() => undefined);
      const had = known.get(path) as { changed: number } | undefined;
      if (info !== undefined && had?.changed === info.mtimeMs) continue;
      const text =
        info === undefined || info.size > MOST_BYTES
          ? ""
          : await readOpen(path).catch(() => "");
      this.#db.exec("BEGIN");
      try {
        if (had !== undefined) this.#drop(path);
        let row = (top.get() as { row: number }).row;
        for (const passage of passagesOf(text))
          insert.run(++row, passage.text, path, passage.line);
        if (info !== undefined) note.run(path, info.mtimeMs);
        this.#db.exec("COMMIT");
      } catch (error) {
        this.#db.exec("ROLLBACK");
        throw error;
      }
    }
    const rows = this.#db.prepare(
      "SELECT rowid AS row, path AS place, text FROM pages WHERE rowid > ? ORDER BY rowid LIMIT 50",
    );
    await this.#vectors.fill(SOURCE, (after) => rows.all(after) as Row[]);
  }

  #drop(path: string): void {
    this.#db.prepare("DELETE FROM pages WHERE path = ?").run(path);
    this.#db.prepare("DELETE FROM page_files WHERE path = ?").run(path);
    this.#vectors.drop(SOURCE, path);
  }
}
