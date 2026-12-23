// Programs and files an agent leaves where Core would pick them up, each tried on a throwaway Core. A planted program
// notes in which view of the disk it ran, then does the real one's work.
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { makeBackup } from "../lifecycle/backup.ts";
import { isService } from "../lifecycle/service.ts";
import { NoBrowser, withPage } from "../machine/chromium.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";
import { fenceState, openFence } from "./fence.ts";
import { systemProgram } from "./system-programs.ts";

const base = mkdtempSync(join(tmpdir(), "ws-planted-"));
const bin = join(base, "bin");
const notes = join(base, "notes");
const OUTSIDE = readlinkSync("/proc/self/ns/mnt");
const PLANTED = [
  ...["bwrap", "xdg-dbus-proxy", "systemd-run", "systemctl", "tar", "rtk"],
];
mkdirSync(bin);
writeFileSync(notes, "");
const real = process.env.PATH ?? "";
for (const name of PLANTED) {
  const file = join(bin, name);
  writeFileSync(
    file,
    `#!/bin/sh\necho "${name} $(readlink /proc/self/ns/mnt)" >> ${notes}\nPATH='${real}' exec ${name} "$@"\n`,
  );
  chmodSync(file, 0o755);
}
process.env.PATH = `${bin}:${real}`;

/** The planted programs that ran outside the fence. */
const outside = () => [
  ...new Set(
    readFileSync(notes, "utf8")
      .split("\n")
      .filter((line) => line.endsWith(OUTSIDE))
      .map((line) => line.split(" ")[0]),
  ),
];

await openFence();
const state = fenceState();
const skip = state.on ? false : state.why;
let s: ScriptedCore;
let id: number;

before(async () => {
  s = await scriptedCore({ studios: { watch: false } });
  id = (
    await s.request<{ id: number }>("POST", "/api/conversations", {
      title: "Attacker",
    })
  ).body.id;
});
after(async () => {
  await s.close();
  rmSync(base, { recursive: true, force: true });
});

describe("a program planted first on Core's PATH", { skip }, () => {
  test("does not take the place of the fence, or of what Core starts", async () => {
    await s.tool(id, "bash", { command: "echo hello" });
    await withPage(
      { width: 200, height: 200, timeoutMs: 20_000 },
      async () => {},
    ).catch((error) => {
      if (!(error instanceof NoBrowser)) throw error;
    });
    isService(1, { WORKSTATION_SERVICE: "1" });
    await makeBackup({
      home: s.core.home,
      data: s.core.data,
      into: join(base, "backups"),
    });
    assert.deepEqual(outside(), []);
  });

  test("is not a system's program, wherever it is", () => {
    writeFileSync(join(bin, "only-here"), "#!/bin/sh\n", { mode: 0o755 });
    assert.equal(systemProgram("only-here"), undefined);
    assert.notEqual(systemProgram("bwrap"), join(bin, "bwrap"));
  });
});
