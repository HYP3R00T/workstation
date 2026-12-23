// Updates this Workstation to the newest commit of its branch's remote (a release reaches `main` there), safely: the
// Update now button in Preferences › About runs it apart from Core, and the owner can run it by hand.
//
//   node apps/core/src/cli/update.ts [--home <machine folder>]     (mise run update)
//
// It fetches the remote branch, refuses when this checkout has commits of its own the remote does not (an update only
// ever fast-forwards), then moves Core onto it with lifecycle/swap.ts: a snapshot of the conversation store, the new
// code installed and built, a graceful restart and a health check, and everything put back if Core is not healthy.
// Each run appends one JSON line to `<home>/core/updates.jsonl` and prints it. One update runs at a time.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  alive,
  fenceFor,
  git,
  type Outcome,
  swapTo,
  tail,
} from "../lifecycle/swap.ts";
import { resolveHome } from "../storage/home.ts";

const { values } = parseArgs({ options: { home: { type: "string" } } });
const home = resolveHome(values.home);
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const report = join(home.core, "updates.jsonl");
const lockFile = join(home.core, "update.lock");
const startedAt = new Date().toISOString();

async function update(): Promise<Outcome> {
  await fenceFor(home);
  let upstream: string;
  try {
    upstream = git(repo, [
      "rev-parse",
      "--abbrev-ref",
      "--symbolic-full-name",
      "@{u}",
    ]);
  } catch {
    return {
      ok: false,
      step: "start",
      detail: "This checkout's branch follows no remote branch.",
    };
  }
  const slash = upstream.indexOf("/");
  const remote = upstream.slice(0, slash);
  const branch = upstream.slice(slash + 1);
  try {
    git(repo, ["fetch", "--quiet", remote, branch]);
  } catch (error) {
    return {
      ok: false,
      step: "fetch",
      detail: `Could not fetch ${upstream}:\n${tail(error)}`,
    };
  }
  const from = git(repo, ["rev-parse", "HEAD"]);
  const target = git(repo, ["rev-parse", "FETCH_HEAD"]);
  if (target === from)
    return { ok: true, step: "start", detail: "Already up to date.", from };
  try {
    git(repo, ["merge-base", "--is-ancestor", from, target]);
  } catch {
    return {
      ok: false,
      step: "start",
      detail: `This checkout has commits ${upstream} does not, so it cannot simply move forward: update it with git yourself.`,
      from,
      to: target,
    };
  }
  let version = target.slice(0, 7);
  try {
    version = (
      JSON.parse(git(repo, ["show", `${target}:package.json`])) as {
        version: string;
      }
    ).version;
  } catch {
    // The commit is name enough.
  }
  return swapTo({ repo, target, what: `Updated to ${version}`, home });
}

mkdirSync(home.core, { recursive: true });
let outcome: Outcome;
if (existsSync(lockFile) && alive(Number(readFileSync(lockFile, "utf8"))))
  outcome = { ok: false, step: "start", detail: "An update is running." };
else {
  writeFileSync(lockFile, String(process.pid), { mode: 0o600 });
  try {
    outcome = await update();
  } catch (error) {
    outcome = { ok: false, step: "error", detail: tail(error) };
  } finally {
    rmSync(lockFile, { force: true });
  }
}
const line = JSON.stringify({
  startedAt,
  endedAt: new Date().toISOString(),
  ...outcome,
});
appendFileSync(report, `${line}\n`, { mode: 0o600 });
console.log(line);
process.exitCode = outcome.ok ? 0 : 1;
