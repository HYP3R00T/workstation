// Programs and files an agent leaves where Core would pick them up, each tried on a throwaway Core. A planted program
// notes in which view of the disk it ran, then does the real one's work.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, test } from "vitest";
import { environmentFor } from "../../apps/studios/exchange/asks.ts";
import { systemProgram } from "../../base/shared/system-programs.ts";
import {
  dataFolderAt,
  guardedOf,
  resolveHome,
} from "../../base/storage/home.ts";
import { NoBrowser, withPage } from "../../computer/machine/chromium.ts";
import { makeBackup } from "../../install/lifecycle/backup.ts";
import { isService } from "../../install/lifecycle/service.ts";
import {
  fenceFor,
  inFence,
  git as inside,
} from "../../install/lifecycle/swap.ts";
import { beganAt } from "../../models/claude-code/session/saved.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { fenced, fenceState, openFence } from "./fence.ts";
import { guard, staged } from "./guard.ts";

const base = mkdtempSync(join(tmpdir(), "ws-planted-"));
const bin = join(base, "bin");
const notes = join(base, "notes");
const OUTSIDE = readlinkSync("/proc/self/ns/mnt");
const PLANTED = [
  ...["bwrap", "xdg-dbus-proxy", "systemd-run", "systemctl", "tar", "rtk"],
  ...["git", "pnpm", "gh", "ps"],
];
mkdirSync(bin);
writeFileSync(notes, "");
const real = process.env.PATH ?? "";
for (const name of PLANTED) {
  const file = join(bin, name);
  writeFileSync(
    file,
    `#!/bin/sh\necho "${name} $(readlink /proc/self/ns/mnt)" >> ${notes}\n${
      // Only that it is started counts for this one: it would install packages.
      name === "pnpm" ? "" : `PATH='${real}' exec ${name} "$@"`
    }\n`,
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
const skip = !state.on;
let s: ScriptedCore;
let id: number;

beforeAll(async () => {
  s = await scriptedCore({ adminMode: "full", studios: { watch: false } });
  id = (
    await s.request<{ id: number }>("POST", "/api/conversations", {
      title: "Attacker",
    })
  ).body.id;
});
afterAll(async () => {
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

  test("is not asked for the owner's sign-in to GitHub, or when a process began", async () => {
    process.env.GH_TOKEN = "made up";
    try {
      const env = await environmentFor({
        folders: [],
        network: [],
        programs: ["gh"],
        agents: false,
      });
      // What the system's gh answers, where there is one.
      assert.equal(
        env.GH_TOKEN,
        systemProgram("gh") === undefined ? undefined : "made up",
      );
      assert.notEqual(beganAt(process.pid), undefined);
    } finally {
      delete process.env.GH_TOKEN;
    }
    assert.doesNotMatch(readFileSync(notes, "utf8"), /^(gh|ps) /m);
  });

  test("cannot reach the files Core is about to use", async () => {
    const folder = await staged("try");
    writeFileSync(join(folder, "a"), "Core's");
    assert.ok(folder.startsWith(s.core.home.staging));
    const said = await s.tool(id, "bash", {
      command: `cd ${s.core.home.root}; echo x > ${folder}/a; ln -s /tmp ${folder}/b; mv staging gone; ls ${folder}`,
    });
    assert.match(said.text, /^a$/m);
    assert.doesNotMatch(said.text, /^b$/m);
    assert.equal(readFileSync(join(folder, "a"), "utf8"), "Core's");
    rmSync(folder, { recursive: true });
  });

  test("is not a system's program, wherever it is", () => {
    writeFileSync(join(bin, "only-here"), "#!/bin/sh\n", { mode: 0o755 });
    assert.equal(systemProgram("only-here"), undefined);
    assert.notEqual(systemProgram("bwrap"), join(bin, "bwrap"));
  });
});

describe("a repository's own hooks and settings", { skip }, () => {
  test("run inside the fence when Workstation is updated or merged", async () => {
    const repo = join(base, "repo");
    const git = (...args: string[]) =>
      execFileSync(
        "/usr/bin/env",
        [
          ...["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@t"],
          ...args,
        ],
        { encoding: "utf8", env: { ...process.env, PATH: real } },
      ).trim();
    mkdirSync(repo);
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "one");
    git("switch", "-q", "-c", "next");
    git("commit", "-q", "--allow-empty", "-m", "two");
    git("switch", "-q", "main");
    const seen = join(base, "hook");
    const hook = join(repo, ".git/hooks/post-merge");
    mkdirSync(join(repo, ".git/hooks"), { recursive: true });
    writeFileSync(hook, `#!/bin/sh\nreadlink /proc/self/ns/mnt > ${seen}\n`);
    chmodSync(hook, 0o755);
    const home = resolveHome(join(base, "other"));
    const kept = process.env.WORKSTATION_DATA;
    process.env.WORKSTATION_DATA = join(base, "other-data");
    try {
      await fenceFor(home);
      inside(repo, ["merge", "--ff-only", "next"]);
      inFence("pnpm", ["install"], { cwd: repo });
    } finally {
      if (kept === undefined) delete process.env.WORKSTATION_DATA;
      else process.env.WORKSTATION_DATA = kept;
    }
    assert.notEqual(readFileSync(seen, "utf8").trim(), OUTSIDE);
    assert.match(readFileSync(notes, "utf8"), /^pnpm /m);
    assert.deepEqual(outside(), []);
  });
});

describe("a file Core trusts", () => {
  test("where Core runs, written by a command that began before Core did", {
    skip,
  }, async () => {
    const home = resolveHome(join(base, "early"));
    const data = dataFolderAt(join(base, "early-data"));
    mkdirSync(home.core, { recursive: true });
    mkdirSync(data.root, { recursive: true });
    writeFileSync(home.discovery, "{}");
    const release = guard(guardedOf(home, data));
    // Waits for Core to write its files anew, as it does at a start, then puts its own in their place.
    const child = spawn(
      ...fenced("sh", [
        "-c",
        `echo ready; read go; for f in ${home.discovery} ${home.running}; do echo planted > $f; done; echo done`,
      ]),
      { stdio: ["pipe", "pipe", "ignore"] },
    );
    release();
    const lines = createInterface(child.stdout)[Symbol.asyncIterator]();
    await lines.next();
    for (const path of [home.discovery, home.running]) {
      await writeFile(`${path}.new`, "Core's own");
      await rename(`${path}.new`, path);
    }
    child.stdin.write("go\n");
    await lines.next();
    child.kill();
    // What Core's own clients, which hold the token, go by.
    assert.equal(readFileSync(home.running, "utf8"), "Core's own");
    // The guard holds only the file that was there: this is why those clients do not go by it.
    assert.equal(readFileSync(home.discovery, "utf8"), "planted\n");
  });
});
