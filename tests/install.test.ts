// scripts/install.sh: what it runs of a release, that a file which is not the published one is never run, and that it leaves an
// installed Workstation alone. The package here only notes how it was called.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeEach, test } from "vitest";
import {
  fenceHelp,
  windowHelp,
} from "../packages/protocol/src/computer/fence-help.ts";

/** It is for Linux on x86-64. */
const skip = process.platform !== "linux" || process.arch !== "x64";
const base = mkdtempSync(join(tmpdir(), "ws-install-"));
const home = join(base, "home");
const from = join(base, "release");
const bin = join(base, "bin");
const calls = join(base, "calls");
/** In place of /proc/sys: this computer's own rules must not count here. */
const system = join(base, "system");
const RESTRICTED = join(system, "kernel/apparmor_restrict_unprivileged_userns");
const VERSION = "0.2.0-dev.1";
const name = `workstation-${VERSION}-linux-x64`;

const program = (path: string, text: string) => {
  writeFileSync(path, `#!/bin/sh\n${text}\n`);
  chmodSync(path, 0o755);
};
mkdirSync(join(from, name, "bin"), { recursive: true });
mkdirSync(bin);
mkdirSync(join(system, "kernel"), { recursive: true });
program(join(from, name, "bin/workstation"), `echo "$@" >> '${calls}'`);
execFileSync("tar", ["-czf", `${name}.tar.gz`, name], { cwd: from });
const sums = execFileSync("sha256sum", [`${name}.tar.gz`], {
  cwd: from,
  encoding: "utf8",
});

afterAll(() => rmSync(base, { recursive: true, force: true }));
beforeEach(() => {
  for (const path of [home, calls])
    rmSync(path, { recursive: true, force: true });
  mkdirSync(home);
  rmSync(RESTRICTED, { force: true });
  program(join(bin, "bwrap"), "exit 0");
  writeFileSync(join(from, "SHA256SUMS"), sums);
});

/** As `curl … | sh -s -- <args>` does. */
const install = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync("sh", ["-s", "--", ...args], {
    input: readFileSync(new URL("../scripts/install.sh", import.meta.url)),
    encoding: "utf8",
    env: {
      ...{ HOME: home, PATH: `${bin}:${process.env.PATH}` },
      ...{
        WORKSTATION_WANT: VERSION,
        WORKSTATION_SYSTEM: system,
        WORKSTATION_FROM: pathToFileURL(from).href,
      },
    },
  });
  return { status, said: stdout + stderr };
};
const called = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");

test("installs Core and the desktop app, and leaves nothing behind", {
  skip,
}, () => {
  const { status, said } = install();
  assert.equal(status, 0, said);
  assert.equal(called(), "install --desktop\n");
  assert.match(said, /add ~\/\.local\/bin to your PATH/);
  assert.deepEqual(readdirSync(join(home, ".cache")), []);
});

test("hands on what was chosen", { skip }, () => {
  assert.equal(install("--dev", "--web", "--no-desktop").status, 0);
  assert.equal(called(), "install --dev --web\n");
  assert.equal(install("--all").status, 1);
});

test("runs nothing of a file that is not the published one", { skip }, () => {
  for (const other of [
    sums.replace(/^./, (a) => (a === "0" ? "1" : "0")),
    "",
  ]) {
    writeFileSync(join(from, "SHA256SUMS"), other);
    const { status, said } = install();
    assert.equal(status, 1);
    assert.match(said, /not the file that was published/);
  }
  assert.equal(called(), "");
  assert.deepEqual(readdirSync(join(home, ".cache")), []);
});

test("leaves an installed one as it is", { skip }, () => {
  mkdirSync(join(home, ".workstation/app/current"), { recursive: true });
  const { status, said } = install();
  assert.equal(status, 0);
  assert.match(said, /workstation update/);
  assert.equal(called(), "");
});

test("installs nothing where bubblewrap does not work, and says what to do", {
  skip,
}, () => {
  program(join(bin, "bwrap"), "echo no uid map >&2; exit 1");
  const other = install();
  assert.equal(other.status, 1);
  assert.match(other.said, /no uid map/);
  writeFileSync(RESTRICTED, "1\n");
  const ubuntu = install();
  assert.equal(ubuntu.status, 1);
  // The same as Workstation itself says.
  for (const line of fenceHelp("x", "apparmor").commands ?? [])
    assert.ok(ubuntu.said.includes(line), line);
  assert.equal(called(), "");
  assert.equal(existsSync(join(home, ".cache")), false);
});

test("says how the desktop app gets the permission that Ubuntu asks for", {
  skip,
}, () => {
  writeFileSync(RESTRICTED, "1\n");
  const { status, said } = install();
  assert.equal(status, 0, said);
  const profile = join(
    home,
    ".workstation/app/desktop/current/resources/apparmor-profile",
  );
  for (const line of windowHelp("apparmor", profile).commands ?? [])
    assert.ok(said.includes(line), line);
  assert.doesNotMatch(install("--no-desktop").said, /apparmor/);
});
