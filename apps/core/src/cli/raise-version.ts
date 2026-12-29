// Gives every package its next version, from the notes in .changeset, right before a merge into the main branch:
//
//   node apps/core/src/cli/raise-version.ts [dev | stable]
//
// A dev version is committed. For a stable one, write its part of CHANGELOG.md anew and commit it then. It goes by the
// tags of the releases: `git fetch --tags` first. The workflows use the other two: --check changes nothing and fails when
// the version in the files cannot be merged, and --notes prints what it brings.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  checkVersion,
  notesAt,
  raiseVersion,
} from "../install/lifecycle/raise-version.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    check: { type: "boolean", default: false },
    notes: { type: "boolean", default: false },
  },
});
const [to = "dev"] = positionals;
if (to !== "dev" && to !== "stable") throw new Error("Say dev or stable.");
const root = resolve(import.meta.dirname, "../../../..");
const run = (program: string, args: string[], cwd: string) =>
  execFileSync(program, args, { cwd, encoding: "utf8" }).trim();
try {
  if (values.check) console.log(checkVersion(root, run));
  else if (values.notes) console.log(notesAt(root, "HEAD", run));
  else {
    const version = raiseVersion(root, to, run);
    console.log(
      to === "dev"
        ? version
        : `${version} is ready. Write its part of CHANGELOG.md anew, then commit all of it as "chore: version ${version}".`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
