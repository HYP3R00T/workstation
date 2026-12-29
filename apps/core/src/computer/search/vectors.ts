// The vectors of what is searched, in the search index: made in the background of a search, a few at a time, so that
// Core goes on answering meanwhile. Without a model there are none, and searches go by words alone.
import type { DatabaseSync } from "node:sqlite";
import { setImmediate as breathe } from "node:timers/promises";
import { type Meaning, nearness, partsOf } from "./meaning.ts";

/** Below this, two texts have nothing to do with each other. */
const LEAST = 0.3;
const AT_ONCE = 40;

export type Row = { row: number; place: string; text: string };

export class Vectors {
  readonly #db: DatabaseSync;
  readonly #meaning: Meaning | undefined;

  constructor(db: DatabaseSync, meaning: Meaning | undefined) {
    this.#db = db;
    this.#meaning = meaning;
    db.exec(`
      CREATE TABLE IF NOT EXISTS vectors (source TEXT NOT NULL, row INTEGER NOT NULL, place TEXT NOT NULL, vector BLOB);
      CREATE INDEX IF NOT EXISTS vectors_row ON vectors (source, row);
    `);
  }

  get on(): boolean {
    return this.#meaning?.there === true;
  }

  /** Makes the vectors of the rows that have none; `rows` gives those after a row, in order. */
  async fill(source: string, rows: (after: number) => Row[]): Promise<void> {
    if (!this.on || this.#meaning === undefined) return;
    const last = this.#db
      .prepare("SELECT max(row) AS row FROM vectors WHERE source = ?")
      .get(source) as { row: number | null };
    const insert = this.#db.prepare(
      "INSERT INTO vectors (source, row, place, vector) VALUES (?, ?, ?, ?)",
    );
    let after = last.row ?? 0;
    for (;;) {
      const next = rows(after).slice(0, AT_ONCE);
      if (next.length === 0) return;
      for (const { row, place, text } of next) {
        after = row;
        const vectors = await Promise.all(
          partsOf(text).map((part) => this.#meaning?.of(part)),
        );
        // One with nothing to say is written down too, so that it is not read again.
        const made = vectors.filter((vector) => vector !== undefined);
        for (const vector of made.length === 0 ? [null] : made)
          insert.run(source, row, place, vector);
      }
      await breathe();
    }
  }

  /** The rows nearest to `query`, the nearest first, in the places that may be searched. */
  async nearest(
    source: string,
    query: string,
    places: ReadonlySet<string> | undefined,
    limit: number,
  ): Promise<number[]> {
    if (!this.on) return [];
    const asked = await this.#meaning?.of(query);
    if (asked === undefined) return [];
    const best = new Map<number, number>();
    for (const found of this.#db
      .prepare(
        "SELECT row, place, vector FROM vectors WHERE source = ? AND vector IS NOT NULL",
      )
      .iterate(source) as Iterable<{
      row: number;
      place: string;
      vector: Uint8Array;
    }>) {
      if (places !== undefined && !places.has(found.place)) continue;
      const near = nearness(asked, new Int8Array(found.vector));
      if (near >= LEAST && near > (best.get(found.row) ?? 0))
        best.set(found.row, near);
    }
    return [...best]
      .sort(([, a], [, b]) => b - a)
      .slice(0, limit)
      .map(([row]) => row);
  }

  drop(source: string, place: string): void {
    this.#db
      .prepare("DELETE FROM vectors WHERE source = ? AND place = ?")
      .run(source, place);
  }

  clear(): void {
    this.#db.exec("DELETE FROM vectors");
  }
}

/** Several lists, each best first, as one: what stands high in more than one comes first. */
export function together<T>(
  lists: readonly (readonly T[])[],
  key: (item: T) => string | number,
): T[] {
  const all = new Map<string | number, { item: T; score: number }>();
  for (const list of lists)
    for (const [at, item] of list.entries()) {
      const have = all.get(key(item)) ?? { item, score: 0 };
      all.set(key(item), { ...have, score: have.score + 1 / (60 + at) });
    }
  return [...all.values()]
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}
