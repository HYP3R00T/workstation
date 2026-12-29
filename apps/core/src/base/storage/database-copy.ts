// A whole copy of a SQLite database that another process may have open and be writing to.
import { DatabaseSync } from "node:sqlite";

/** The name of a studio's own database in its data folder. */
export const STUDIO_DATABASE = "data.sqlite";

/** Copies every change that is finished; `to` must not exist. */
export function copyDatabase(from: string, to: string): void {
  const db = new DatabaseSync(from, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
}
