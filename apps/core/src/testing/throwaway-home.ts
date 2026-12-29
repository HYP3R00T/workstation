// A home folder made for one test file, which tries to break out of a sandbox: what it aims at is all in here, so an
// attack that works harms nothing. Import it before anything that reads where home is as it loads.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Not in /tmp, which is another folder inside the sandbox, nor where Core's own code is, which a studio may read.
const place = fileURLToPath(new URL("../../../../.cache", import.meta.url));
mkdirSync(place, { recursive: true });
const base = mkdtempSync(join(place, "sandbox-test-"));
export const home = join(base, "home");
for (const name of ["home/.cache", "home/.local/bin", "home/Documents", "tmp"])
  mkdirSync(join(base, name), { recursive: true });
process.env.HOME = home;
process.env.TMPDIR = join(base, "tmp");
process.env.PATH = [dirname(process.execPath), process.env.PATH].join(
  delimiter,
);
delete process.env.PNPM_HOME;
// Set by the fence around a merge's checks (safety/fence/fence.ts), to the real one.
delete process.env.pnpm_config_store_dir;
delete process.env.RTK_DB_PATH;
delete process.env.RTK_RECALL_DB;
if (homedir() !== home) throw new Error("The home folder is not the test's.");

export const removeHome = (): void =>
  rmSync(base, { recursive: true, force: true });
