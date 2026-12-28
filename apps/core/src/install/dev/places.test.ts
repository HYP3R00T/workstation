// Workstation Dev runs code that agents just wrote, so these are what that code could try: to reach the Workstation in
// use, and, from an agent's own fence, to have Dev's process manager start something.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, test } from "vitest";
import {
  dataFolderAt,
  guardedOf,
  resolveHome,
} from "../../base/storage/home.ts";
import { fenced, openFence } from "../../safety/fence/fence.ts";
import { guard } from "../../safety/fence/guard.ts";

const base = mkdtempSync(join(tmpdir(), "ws-in-dev-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const live = resolveHome(join(base, "live"));
const dev = `${live.root}-dev`;
mkdirSync(live.core, { recursive: true });
writeFileSync(live.token, "the-owners-token\n");

const skip = !(await openFence()).on;
const inDev = (script: string) =>
  spawnSync(
    process.execPath,
    [join(import.meta.dirname, "../../cli/in-dev.ts"), "sh", "-c", script],
    {
      cwd: import.meta.dirname,
      encoding: "utf8",
      env: { ...process.env, WORKSTATION_HOME: live.root },
    },
  );

describe("a command in Dev's fence", { skip }, () => {
  test("has a home of its own, and neither sees nor changes the Workstation in use", () => {
    const { stdout, status } = inDev(`readlink /proc/self/ns/mnt
echo "home $WORKSTATION_HOME"
echo mine > "$WORKSTATION_HOME/mine"
cat '${live.token}'
echo x > '${live.token}'
echo x > '${live.core}/planted'
echo x > planted
echo x > /tmp/ws-in-dev-planted
exit 3`);
    assert.equal(status, 3);
    assert.ok(!stdout.includes(readlinkSync("/proc/self/ns/mnt")));
    assert.match(stdout, new RegExp(`^home ${dev}$`, "m"));
    assert.doesNotMatch(stdout, /the-owners-token/);
    assert.equal(readFileSync(join(dev, "mine"), "utf8"), "mine\n");
    assert.equal(readFileSync(live.token, "utf8"), "the-owners-token\n");
    for (const path of [
      join(live.core, "planted"),
      join(import.meta.dirname, "planted"),
      "/tmp/ws-in-dev-planted",
    ])
      assert.equal(existsSync(path), false, path);
  });

  test("keeps the process manager's socket where no agent finds it", () => {
    inDev(`mkdir -p "$PITCHFORK_STATE_DIR"
echo here > "$PITCHFORK_STATE_DIR/socket"`);
    const place = join(dev, "logs", "pitchfork", "socket");
    assert.equal(readFileSync(place, "utf8"), "here\n");
    const release = guard(
      guardedOf(live, dataFolderAt(join(base, "live-data"))),
    );
    try {
      const said = execFileSync(
        ...fenced("sh", ["-c", `cat '${place}' 2>&1; ls -A '${dev}/logs'`]),
        { encoding: "utf8" },
      );
      assert.doesNotMatch(said, /^here$|^pitchfork$/m);
    } finally {
      release();
    }
  });
});
