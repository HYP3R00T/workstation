// The list, as plain functions over the studio's database.
import type { StudioContext } from "@workstation/studio-api";

export type Item = { id: number; text: string; done: boolean };
type Database = Pick<StudioContext["db"], "all" | "get" | "run">;

/** Each runs once, in order. Never change one that has run; add another. */
export const TABLES = [
  "CREATE TABLE items(id INTEGER PRIMARY KEY, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)",
];

export const listItems = (db: Database): Item[] =>
  db
    .all<{ id: number; text: string; done: number }>(
      "SELECT id, text, done FROM items ORDER BY id",
    )
    .map((item) => ({ ...item, done: item.done === 1 }));

export function addItem(db: Database, text: string): void {
  const words = text.trim();
  if (words === "") throw new Error("Write something first.");
  db.run("INSERT INTO items(text) VALUES (?)", words);
}

export function setDone(db: Database, id: number, done: boolean): void {
  if (db.get("SELECT id FROM items WHERE id = ?", id) === undefined)
    throw new Error(`There is no item ${id}.`);
  db.run("UPDATE items SET done = ? WHERE id = ?", done ? 1 : 0, id);
}
