// Backs Workstation up, or restores a backup. Core runs this apart from itself: a backup must not hold it up, and a
// restore stops it.
//
//   node apps/core/src/cli/backup.ts [--home <machine folder>] [--into <folder>] [--daily --keep 7]   (workstation backup)
//   node apps/core/src/cli/backup.ts --restore <file> [--home <machine folder>]                       (workstation restore)
//
// A restore checks the file, stops Core once its running turns ended, puts the backup in place, starts Core and checks
// that it is healthy; if not, everything goes back. What it replaced is kept beside the owner's folder. Each run
// appends one JSON line to `<home>/core/backups.jsonl` and prints it. One runs at a time.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { makeBackup, prepareRestore } from "../lifecycle/backup.ts";
import {
  alive,
  dataFolderOf,
  healthy,
  launch,
  runningCore,
  stopCore,
} from "../lifecycle/swap.ts";
import { messageOf } from "../shared/errors.ts";
import { dataFolderAt, dataUserHome, resolveHome } from "../storage/home.ts";

const { values } = parseArgs({
  options: {
    home: { type: "string" },
    into: { type: "string" },
    /** The owner's folder, when Core says which; else found as Core finds it. */
    data: { type: "string" },
    daily: { type: "boolean", default: false },
    keep: { type: "string" },
    restore: { type: "string" },
  },
});
const home = resolveHome(values.home);
const lockFile = join(home.core, "backup.lock");
type Outcome = { ok: boolean; detail: string; file?: string };

const folderOf = (core: ReturnType<typeof runningCore>) =>
  values.data === undefined
    ? dataFolderOf(home, core, dataUserHome(home, homedir()))
    : dataFolderAt(resolve(values.data));

async function backup(): Promise<Outcome> {
  const data = await folderOf(runningCore(home));
  const file = await makeBackup({
    home,
    data,
    into: resolve(values.into ?? join(home.root, "backups")),
    ...(values.daily ? { kind: "daily" as const } : {}),
    ...(values.keep === undefined ? {} : { keep: Number(values.keep) }),
  });
  return { ok: true, detail: `Backed up to ${file}.`, file };
}

async function restore(file: string): Promise<Outcome> {
  const core = runningCore(home);
  const data = await folderOf(core);
  const ready = await prepareRestore(resolve(file), home, data);
  let restored: Awaited<ReturnType<typeof ready.swap>>;
  try {
    if (core !== undefined) await stopCore(core);
    restored = await ready.swap();
  } catch (error) {
    await ready.drop();
    if (core !== undefined) launch(core, home);
    throw error;
  }
  const kept = `What was there before is in ${restored.before}.${restored.leftOut.length === 0 ? "" : ` Left out: ${restored.leftOut.join(" ")}`}`;
  const done = `Restored ${basename(file)}. ${kept}`;
  if (core === undefined) return { ok: true, detail: done };
  launch(core, home);
  const problem = await healthy(home, core);
  if (problem === undefined) return { ok: true, detail: done };
  const now = runningCore(home);
  if (now !== undefined) await stopCore(now);
  await restored.revert();
  launch(core, home);
  return {
    ok: false,
    detail: `Core did not start with the backup (${problem}), so everything was put back.`,
  };
}

await mkdir(home.core, { recursive: true });
let outcome: Outcome;
if (existsSync(lockFile) && alive(Number(readFileSync(lockFile, "utf8"))))
  outcome = { ok: false, detail: "A backup or a restore is running." };
else {
  writeFileSync(lockFile, String(process.pid), { mode: 0o600 });
  try {
    outcome =
      values.restore === undefined
        ? await backup()
        : await restore(values.restore);
  } catch (error) {
    outcome = { ok: false, detail: messageOf(error) };
  } finally {
    rmSync(lockFile, { force: true });
  }
}
const line = JSON.stringify({
  at: Date.now(),
  kind: values.restore === undefined ? "backup" : "restore",
  ...outcome,
});
await appendFile(join(home.core, "backups.jsonl"), `${line}\n`, {
  mode: 0o600,
});
console.log(process.stdout.isTTY ? outcome.detail : line);
process.exitCode = outcome.ok ? 0 : 1;
