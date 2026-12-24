// Runs every test. The desktop app's safety tests need it packed, which takes long, so they run only when asked:
//
//   pnpm test             all but those, and says that they were left out
//   pnpm test --desktop   those alone: packs the app and runs all of its tests with it, on an invisible desktop (sway)
import { spawnSync } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

const APP = "WORKSTATION_DESKTOP_APP";
const ROOT = join(import.meta.dirname, "..");
const run = (command: string, args: string[], env = {}) => {
  const { status } = spawnSync(command, args, {
    ...{ cwd: ROOT, stdio: "inherit" },
    env: { ...process.env, ...env },
  });
  if (status !== 0) process.exit(status ?? 1);
};

if (process.argv.includes("--desktop")) {
  // On the disk, not in memory: it is large.
  mkdirSync(join(ROOT, "apps/desktop/.cache"), { recursive: true });
  const to = mkdtempSync(join(ROOT, "apps/desktop/.cache/packed-"));
  process.on("exit", () => rmSync(to, { recursive: true, force: true }));
  run(process.execPath, ["apps/desktop/scripts/pack.ts", "--to", to]);
  // One file after another: two invisible desktops that start together would be taken for each other.
  run(
    "pnpm",
    ["--filter", "@workstation/desktop", "test", "--test-concurrency=1"],
    { [APP]: join(to, `workstation-desktop-${process.arch}`) },
  );
} else {
  run(process.execPath, [
    ...["--test", ...globSync("scripts/tests/*.test.ts", { cwd: ROOT })],
  ]);
  run("pnpm", ["-r", "test"]);
  if (process.env[APP] === undefined)
    console.log(
      "\nLeft out: the desktop app's safety tests. To run them: pnpm test --desktop",
    );
}
