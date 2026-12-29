// Installing, with a package that is a few lines of shell in place of Workstation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, test } from "vitest";
import { run, type Step, why } from "./command.ts";
import { type CorePackage, install } from "./install.ts";

const base = mkdtempSync(join(tmpdir(), "ws-desktop-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const work = join(base, "work");

function packageThat(name: string, says: string): CorePackage {
  mkdirSync(join(base, name, "bin"), { recursive: true });
  const program = join(base, name, "bin/workstation");
  writeFileSync(program, `#!/bin/sh\n${says}\n`, { mode: 0o755 });
  const file = join(base, `${name}.tar.gz`);
  execFileSync("tar", ["-C", base, "-czf", file, name]);
  return {
    url: pathToFileURL(file).href,
    sha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
    size: statSync(file).size,
  };
}

test("runs the package's own install and tells its steps", async () => {
  const ran = join(base, "ran");
  const steps: string[] = [];
  await install(
    packageThat(
      "good",
      `echo "$@" > ${ran}; echo '{"step":"copy"}'; echo '{"ok":true}'`,
    ),
    work,
    ({ step }) => steps.push(step),
  );
  assert.equal(readFileSync(ran, "utf8").trim(), "install --json");
  assert.deepEqual([...new Set(steps)], ["download", "unpack", "copy"]);
  assert.deepEqual(readdirSync(work), []);
});

test("runs nothing of a file that is not the one that was meant", async () => {
  const ran = join(base, "ran-bad");
  const meant = packageThat("bad", `touch ${ran}; echo '{"ok":true}'`);
  for (const wrong of [
    { ...meant, sha256: "0".repeat(64) },
    { ...meant, size: meant.size - 1 },
    { ...meant, url: "http://127.0.0.1:1/x" },
  ])
    await assert.rejects(install(wrong, work, () => {}));
  assert.equal(readdirSync(base).includes("ran-bad"), false);
  assert.deepEqual(readdirSync(work), []);
});

test("passes on why the command failed", async () => {
  const failing = packageThat(
    "failing",
    `echo '{"ok":false,"error":"bubblewrap is missing."}'; exit 1`,
  );
  await assert.rejects(
    install(failing, work, () => {}),
    /bubblewrap is missing/,
  );
});

test("a missing library is named with its package", () => {
  assert.match(
    why("bin/node: error while loading shared libraries: libatomic.so.1: no"),
    /libatomic1 \(Ubuntu/,
  );
  assert.equal(why(" broken\n"), "broken");
});

test("a command that hangs is ended, and says so", async () => {
  const program = join(base, "hangs");
  writeFileSync(program, "#!/bin/sh\nexec sleep 60\n", { mode: 0o755 });
  const since = Date.now();
  await assert.rejects(
    run(program, ["status"], undefined, 300),
    /did not answer within 0.3 seconds.*workstation status/,
  );
  assert.ok(Date.now() - since < 5000);
});

test("a command that says nothing is a failure, with what it wrote", async () => {
  const program = join(base, "silent");
  writeFileSync(program, "#!/bin/sh\necho broken >&2\n", { mode: 0o755 });
  const steps: Step[] = [];
  await assert.rejects(
    run(program, [], (step) => steps.push(step)),
    /broken/,
  );
  assert.deepEqual(steps, []);
});
