// Gives every package its next version and commits that, right before a merge into the main branch:
//
//   node apps/core/src/cli/raise-version.ts [dev | patch | minor | major] [--check]
//
// It goes by the tags of the releases: `git fetch --tags` first. --check changes nothing, and fails when the version in
// the files is out already. The last line it prints is the version.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { raiseVersion, versionOf } from "../install/lifecycle/raise-version.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { check: { type: "boolean", default: false } },
});
const [level = "dev"] = positionals;
if (
  level !== "dev" &&
  level !== "patch" &&
  level !== "minor" &&
  level !== "major"
)
  throw new Error("Say dev, patch, minor or major.");
const root = resolve(import.meta.dirname, "../../../..");
const run = (program: string, args: string[], cwd: string) =>
  execFileSync(program, args, { cwd, encoding: "utf8" }).trim();
if (values.check) {
  const { version, ahead } = versionOf(root, run);
  console.log(version);
  if (!ahead) {
    console.error(
      `${version} is out already, or a later one is. Run: node apps/core/src/cli/raise-version.ts`,
    );
    process.exitCode = 1;
  }
} else console.log(raiseVersion(root, level, run));
