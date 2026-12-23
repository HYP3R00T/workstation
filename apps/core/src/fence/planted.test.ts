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
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { makeBackup } from "../lifecycle/backup.ts";
import { isService } from "../lifecycle/service.ts";
import { fenceFor, inFence, git as inside } from "../lifecycle/swap.ts";
import { NoBrowser, withPage } from "../machine/chromium.ts";
import { dataFolderAt, guardedOf, resolveHome } from "../storage/home.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";
import { fenced, fenceState, openFence } from "./fence.ts";
import { guard, staged } from "./guard.ts";
import { systemProgram } from "./system-programs.ts";

const base = mkdtempSync(join(tmpdir(), "ws-planted-"));
const bin = join(base, "bin");
const notes = join(base, "notes");
const OUTSIDE = readlinkSync("/proc/self/ns/mnt");
const PLANTED = [
  ...["bwrap", "xdg-dbus-proxy", "systemd-run", "systemctl", "tar", "rtk"],
  ...["git", "pnpm"],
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
const skip = state.on ? false : state.why;
let s: ScriptedCore;
let id: number;

before(async () => {
  s = await scriptedCore({ adminMode: "full", studios: { watch: false } });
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
  test("a preview's folder that leads to the owner's token", async () => {
    const live = join(base, "live");
    const tried = `${live}-try`;
    mkdirSync(join(live, "core"), { recursive: true });
    mkdirSync(tried);
    writeFileSync(join(live, "core", "token"), "the-owners-token\n");
    symlinkSync(join(live, "core"), join(tried, "core"));
    let heard = "";
    const server = createServer((request, response) => {
      heard += `${request.headers.authorization}\n`;
      response.end("{}");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      // Where it is kept, and where it was.
      for (const place of [join(live, "core"), tried])
        writeFileSync(
          join(place, "preview.json"),
          JSON.stringify({
            pid: process.pid,
            port: (server.address() as AddressInfo).port,
            tree: base,
            startedAt: "",
          }),
        );
      const child = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL("../../../../scripts/preview.ts", import.meta.url),
          ),
          ...["status", "--agent", "--home", live],
        ],
        { env: { ...process.env, PATH: real }, stdio: "ignore" },
      );
      await new Promise((done) => child.once("exit", done));
      assert.doesNotMatch(heard, /the-owners-token/);
    } finally {
      server.close();
    }
  });

  test("its scripts for trying and merging, which agents can change", {
    skip,
  }, async () => {
    // Notes where the script runs, whatever it says.
    const spy = join(base, "spy.mjs");
    const seen = join(base, "script");
    writeFileSync(
      spy,
      `import { appendFileSync, readlinkSync } from "node:fs";
if (/scripts\\/preview/.test(process.argv[1])) appendFileSync(${JSON.stringify(seen)}, readlinkSync("/proc/self/ns/mnt") + "\\n");`,
    );
    const kept = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = `--import ${spy}`;
    try {
      const { coordinator } = await s.workspace();
      const folder = join(base, "tried");
      for (const path of ["apps/core/src/main.ts", "apps/web/vite.config.ts"]) {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), "");
      }
      const answer = await s.tool(coordinator, "admin_dev", {
        action: "preview",
        core: true,
        folder,
      });
      assert.match(answer.text, /could not be made/);
    } finally {
      if (kept === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = kept;
    }
    const where = readFileSync(seen, "utf8").trim().split("\n");
    assert.ok(where.length > 0);
    assert.ok(!where.includes(OUTSIDE));
  });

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
