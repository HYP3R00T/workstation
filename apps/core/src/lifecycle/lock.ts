// A file that lets one program at a time do something: an update, a backup, a merge.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { alive } from "./swap.ts";

/** Whether the program that wrote this lock still runs. */
export function lockHeld(file: string): boolean {
  try {
    const pid = Number(readFileSync(file, "utf8"));
    return pid > 0 && alive(pid);
  } catch {
    return false;
  }
}

/** Does `work` while no other program holds the lock; gives `busy` when one does. */
export async function oneAtATime<T>(
  file: string,
  busy: T,
  work: () => Promise<T>,
): Promise<T> {
  if (lockHeld(file)) return busy;
  rmSync(file, { force: true });
  try {
    // Two that start at the same moment: the first one's file is there.
    writeFileSync(file, String(process.pid), { mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return busy;
    throw error;
  }
  try {
    return await work();
  } finally {
    rmSync(file, { force: true });
  }
}
