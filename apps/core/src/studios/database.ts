// A studio's own SQLite database, `data.sqlite` in its data folder, made when first used. Inside a step (steps.ts) each
// changed row leaves the statement that puts it back, written by triggers that live only in this connection, the way
// sqlite.org/undoredo.html does it.
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { DatabaseValue, StudioContext } from "@workstation/studio-api";
import type { Step, Steps } from "./steps.ts";

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
const given = (values: DatabaseValue[]): SQLInputValue[] =>
  values.map((value) =>
    typeof value === "boolean" ? Number(value) : (value ?? null),
  );

export function studioDatabase(
  path: string,
  steps: Steps,
  /** Rows may have changed. */
  changed: () => void,
): StudioContext["db"] & { close(): void } {
  let opened: DatabaseSync | undefined;
  let watched = "";
  /** The step the connection's triggers write for; 0 for none. */
  let writing = 0;

  const db = (): DatabaseSync => {
    if (opened !== undefined) return opened;
    opened = new DatabaseSync(path);
    opened.exec(`PRAGMA journal_mode = WAL; PRAGMA temp_store = MEMORY;
      CREATE TEMP TABLE _undo(n INTEGER PRIMARY KEY, step INTEGER, sql TEXT);
      CREATE TEMP TABLE _step(id INTEGER); INSERT INTO _step VALUES (0);`);
    return opened;
  };

  /** Makes the triggers for the tables there are now, after a change to them. */
  const watch = () => {
    const at = db();
    const tables = at
      .prepare(
        "SELECT name, sql FROM main.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as { name: string; sql: string }[];
    const now = JSON.stringify(tables);
    if (now === watched) return;
    watched = now;
    for (const { name } of at
      .prepare("SELECT name FROM temp.sqlite_schema WHERE type = 'trigger'")
      .all() as { name: string }[])
      at.exec(`DROP TRIGGER temp.${quoted(name)}`);
    for (const { name, sql } of tables) {
      // Without a rowid there is nothing to find the row by; a virtual table has no triggers.
      if (/WITHOUT\s+ROWID|^CREATE\s+VIRTUAL/i.test(sql)) continue;
      const columns = (
        at.prepare(`PRAGMA main.table_xinfo(${quoted(name)})`).all() as {
          name: string;
          hidden: number;
        }[]
      )
        .filter((column) => column.hidden === 0)
        .map((column) => quoted(column.name));
      const table = quoted(name);
      const on = (what: string, back: string) =>
        at.exec(`CREATE TEMP TRIGGER ${quoted(`_${what}_${name}`)} AFTER ${what} ON main.${table}
          WHEN (SELECT id FROM _step) > 0 BEGIN
          INSERT INTO _undo(step, sql) VALUES ((SELECT id FROM _step), ${back}); END`);
      on(
        "INSERT",
        `${literal(`DELETE FROM ${table} WHERE rowid = `)} || new.rowid`,
      );
      on(
        "DELETE",
        `${literal(`INSERT INTO ${table}(rowid, ${columns.join(", ")}) VALUES (`)} || old.rowid || ${columns
          .map((column) => `',' || quote(old.${column})`)
          .join(" || ")} || ')'`,
      );
      on(
        "UPDATE",
        `${literal(`UPDATE ${table} SET rowid = `)} || old.rowid || ${columns
          .map(
            (column) =>
              `CASE WHEN old.${column} IS new.${column} THEN '' ELSE ${literal(`, ${column} = `)} || quote(old.${column}) END`,
          )
          .join(" || ")} || ' WHERE rowid = ' || new.rowid`,
      );
    }
  };

  const takeBack = (step: Step) => () => {
    const rows = db()
      .prepare("SELECT sql FROM _undo WHERE step = ? ORDER BY n DESC")
      .all(step.id) as { sql: string }[];
    transaction(() => {
      db().exec("PRAGMA defer_foreign_keys = ON");
      for (const { sql } of rows) db().exec(sql);
    });
  };

  /** Rows changed since the connection opened; the notes for undo count too, which does no harm. */
  let seen = 0;
  const count = () =>
    (db().prepare("SELECT total_changes() AS n").get() as { n: number }).n;

  /** Has what follows written down for the step it belongs to. */
  const attend = () => {
    const step = steps.now;
    const id = step?.id ?? 0;
    if (id !== 0) watch();
    if (id !== writing) {
      db().prepare("UPDATE _step SET id = ?").run(id);
      writing = id;
    }
    if (depth === 0) seen = count();
    return step;
  };
  const written = (step: Step | undefined) => {
    if (depth > 0 || count() === seen) return;
    changed();
    if (step === undefined || step.back.some((back) => mine.has(back))) return;
    const any = db()
      .prepare("SELECT 1 FROM _undo WHERE step = ? LIMIT 1")
      .get(step.id);
    if (any === undefined) return;
    const back = takeBack(step);
    mine.add(back);
    step.back.push(back);
    db().prepare("DELETE FROM _undo WHERE step < ?").run(steps.oldest);
  };
  const mine = new WeakSet<() => void | Promise<void>>();

  let depth = 0;
  const transaction = <T>(work: () => T): T => {
    if (depth > 0) return work();
    const step = attend();
    db().exec("BEGIN IMMEDIATE");
    depth += 1;
    try {
      const value = work();
      if (value instanceof Promise)
        throw new Error("A transaction's work cannot wait for anything.");
      db().exec("COMMIT");
      return value;
    } catch (error) {
      db().exec("ROLLBACK");
      throw error;
    } finally {
      depth -= 1;
      written(step);
    }
  };

  return {
    migrate: (changes) => {
      const at = db().prepare("PRAGMA user_version").get() as {
        user_version: number;
      };
      for (const [index, sql] of changes.entries()) {
        if (index < at.user_version) continue;
        db().exec("BEGIN IMMEDIATE");
        try {
          db().exec(sql);
          db().exec(`PRAGMA user_version = ${index + 1}`);
          db().exec("COMMIT");
        } catch (error) {
          db().exec("ROLLBACK");
          throw error;
        }
      }
    },
    all: (sql, ...values) => {
      const step = attend();
      const statement = db().prepare(sql);
      const rows = statement.all(...given(values));
      written(step);
      return rows as never;
    },
    get: (sql, ...values) => {
      const step = attend();
      const row = db()
        .prepare(sql)
        .get(...given(values));
      written(step);
      return row as never;
    },
    run: (sql, ...values) => {
      const step = attend();
      const done = db()
        .prepare(sql)
        .run(...given(values));
      written(step);
      return {
        changes: Number(done.changes),
        id: Number(done.lastInsertRowid),
      };
    },
    transaction,
    close: () => opened?.close(),
  };
}
