// One Core per data folder. Durable allows one writer process per storage and does no cross-process locking itself.
//
// The lock is an SQLite database held in exclusive locking mode. SQLite takes an operating-system file lock, which the
// kernel releases when the process dies, also on `kill -9`, so a crashed Core never leaves a stale lock behind and a
// reused process ID cannot fool it.
import { chmodSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export class CoreAlreadyRunning extends Error {
  constructor(path: string) {
    super(`Another Core holds ${path}. Only one Core may run per data folder.`);
    this.name = "CoreAlreadyRunning";
  }
}

export type Lock = { release(): void };

export function acquireLock(path: string): Lock {
  const database = new DatabaseSync(path, { timeout: 0 });
  chmodSync(path, 0o600);
  try {
    // The first write transaction in exclusive mode takes the lock, and the connection keeps it until it closes.
    database.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;");
  } catch (error) {
    database.close();
    if (error instanceof Error && /locked|busy/i.test(error.message))
      throw new CoreAlreadyRunning(path);
    throw error;
  }
  return {
    release: () => {
      if (database.isOpen) database.close();
    },
  };
}
