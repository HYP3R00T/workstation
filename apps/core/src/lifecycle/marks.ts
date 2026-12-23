// How the owner's data is stored, as a few marks: the layout of their folder, and the shape of the conversation store and
// of the databases of the studios that come with Workstation. A trial (trial.ts) takes them before it begins. When they
// are the same later, the version from before can read everything the trial wrote.
//
// What is new beside the rest, such as another table, changes nothing for an older version, which does not look at it.
// Settings and schedules are no mark either: an older version leaves in place what it does not know. The record of what
// ran is none, because a restore never replaces it.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CODE, readJson } from "../storage/app.ts";
import { STUDIO_DATABASE } from "../storage/database-copy.ts";
import type { DataFolder } from "../storage/home.ts";

/** The studios that come with Workstation, one folder each. */
const SHIPPED = join(CODE, "studios");

/** By name, such as `store/table entries`. A later version may add names, never use one for something else. */
export type Marks = Record<string, string | number>;

/** Does `work` with a database that another process may have open; undefined when there is none. */
function reading<T>(
  file: string,
  work: (db: DatabaseSync) => T,
): T | undefined {
  if (!existsSync(file)) return undefined;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return work(db);
  } finally {
    db.close();
  }
}

const shapeOf = (name: string, file: string): Marks =>
  reading(file, (db) => {
    const { user_version } = db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    const parts = db
      .prepare("SELECT type, name, sql FROM sqlite_schema WHERE sql NOT NULL")
      .all() as { type: string; name: string; sql: string }[];
    return {
      [`${name}/version`]: user_version,
      ...Object.fromEntries(
        parts.map((part) => [`${name}/${part.type} ${part.name}`, part.sql]),
      ),
    };
  }) ?? {};

export function marksOf(data: DataFolder): Marks {
  const marks: Marks = {
    layout: readJson<{ layout?: number }>(data.marker)?.layout ?? 0,
    ...shapeOf("store", data.durable),
  };
  reading(data.durable, (db) => {
    if (marks["store/table durable_schema"] !== undefined)
      marks.store = Number(
        db.prepare("SELECT max(version) AS v FROM durable_schema").get()?.v,
      );
    if (marks["store/table document_revisions"] === undefined) return;
    const kinds = db.prepare(
      "SELECT d.kind AS kind, max(r.version) AS version FROM documents d JOIN document_revisions r ON r.document_id = d.id GROUP BY d.kind",
    );
    for (const { kind, version } of kinds.all())
      marks[`store/document ${kind}`] = Number(version);
  });
  for (const id of existsSync(SHIPPED) ? readdirSync(SHIPPED) : [])
    Object.assign(
      marks,
      shapeOf(`studio ${id}`, join(data.studioData, id, STUDIO_DATABASE)),
    );
  return marks;
}

/** Whether data with the marks `then` is stored in another way now. */
export const changed = (then: Marks, now: Marks): boolean =>
  Object.entries(then).some(([name, mark]) => {
    const later = now[name];
    // Documents come and go; only a newer way to write one counts.
    if (name.startsWith("store/document "))
      return Number(later ?? 0) > Number(mark);
    // A studio whose data the owner removed left nothing to read.
    const studio = /^studio [^/]+\//.exec(name)?.[0];
    if (studio !== undefined && now[`${studio}version`] === undefined)
      return false;
    return later !== mark;
  });

/** The newest record in the conversation store, to count from: messages, and those that wait for an answer to end. */
export const newestIn = (data: DataFolder): number =>
  reading(data.durable, (db) => {
    try {
      return Number(
        db.prepare("SELECT max(id) AS id FROM record_ids").get()?.id ?? 0,
      );
    } catch {
      return 0;
    }
  }) ?? 0;

/** How many messages the owner wrote after `newest`; undefined when a newer version keeps them in a way not known here. */
export const writtenSince = (
  data: DataFolder,
  newest: number,
): number | undefined =>
  reading(data.durable, (db) => {
    try {
      const count = (sql: string) => Number(db.prepare(sql).get(newest)?.n);
      return (
        count(
          `SELECT count(*) AS n FROM entries WHERE id > ?1
             AND json_extract(record, '$.kind') = 'workstation.user'
             AND json_extract(record, '$.data.from.source.kind') = 'owner'
             AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.id <= ?1
               AND json_extract(s.record, '$.entry') = entries.id)`,
        ) +
        count(
          "SELECT count(*) AS n FROM submissions WHERE id > ?1 AND status = 'queued'",
        )
      );
    } catch {
      return undefined;
    }
  });
