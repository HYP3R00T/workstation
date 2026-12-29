// A restore that is cut off, as by a power cut, or for which there is no room: at every change it makes to the disk. The
// data is then all from the backup or all as it was, and what it replaced is kept.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, test } from "vitest";
import { dataFolderAt, resolveHome } from "../../base/storage/home.ts";
import { acquireLock } from "../../base/storage/lock.ts";
import { type Cut, changesOf, cutAt, everyCut } from "../../testing/cut-off.ts";
import { startApp } from "./app.ts";
import { makeBackup } from "./backup.ts";
import { finishRestore, prepareRestore } from "./restore.ts";

const base = mkdtempSync(join(tmpdir(), "ws-restore-"));
const home = resolveHome(join(base, "machine"));
const data = dataFolderAt(join(base, "mine", "Workstation"));
const beside = dirname(data.root);
let file: string;

/** Every place a restore changes, each saying which time it is from. */
const PLACES = [
  join(data.root, "note"),
  join(home.core, "usage-days.json"),
  join(home.studios, "one", "code"),
];
const put = (text: string) => {
  for (const path of PLACES) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
};
const finish = `
  import { finishRestore } from ${JSON.stringify(new URL("./restore.ts", import.meta.url).href)};
  import { resolveHome } from ${JSON.stringify(new URL("../../base/storage/home.ts", import.meta.url).href)};
  await finishRestore(resolveHome(${JSON.stringify(home.root)}));`;
const said = () => PLACES.map((path) => readFileSync(path, "utf8"));
const kept = () =>
  readdirSync(beside).filter((name) => name.includes("-before-restore-"));

const all = (text: string) => PLACES.map(() => text);
const program = (after = "") => `
  import { prepareRestore } from ${JSON.stringify(new URL("./restore.ts", import.meta.url).href)};
  import { dataFolderAt, resolveHome } from ${JSON.stringify(new URL("../../base/storage/home.ts", import.meta.url).href)};
  const ready = await prepareRestore(${JSON.stringify(file)}, resolveHome(${JSON.stringify(home.root)}), dataFolderAt(${JSON.stringify(data.root)}));
  const done = await ready.swap();
  ${after}`;

const fresh = async () => {
  rmSync(beside, { recursive: true, force: true });
  put("now");
  // Only there now: a restore leaves it out, and going back brings it again.
  writeFileSync(join(data.root, "later"), "later");
};

beforeAll(async () => {
  mkdirSync(home.core, { recursive: true });
  put("then");
  file = await makeBackup({ home, data, into: join(base, "backups") });
});
beforeEach(fresh);
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** What is there after a restore that ended by itself or was finished later. */
function isWhole(where: string): "then" | "now" {
  const time = said()[0] === "then" ? "then" : "now";
  assert.deepEqual(said(), all(time), where);
  assert.equal(existsSync(join(data.root, "later")), time === "now", where);
  if (time === "then") {
    const [name = ""] = kept();
    assert.equal(
      readFileSync(join(beside, name, "note"), "utf8"),
      "now",
      where,
    );
    assert.equal(
      readFileSync(join(beside, name, "machine/usage-days.json"), "utf8"),
      "now",
      where,
    );
  } else assert.deepEqual(kept(), [], where);
  assert.equal(existsSync(join(home.core, "restoring.json")), false, where);
  return time;
}

test("cut off anywhere, the rest is done later", async () => {
  const seen = new Set<string>();
  const cuts = await everyCut(
    program(),
    "restoring.json",
    async (at, run) => {
      await finishRestore(home);
      seen.add(isWhole(`cut ${at}: ${run.said}`));
      // Once more changes nothing.
      await finishRestore(home);
      isWhole(`cut ${at}, again`);
    },
    "kill",
    fresh,
  );
  assert.ok(cuts > 10, `${cuts} cuts`);
  assert.deepEqual([...seen].sort(), ["now", "then"]);
});

test("cut off anywhere while it is taken back, that is done later", async () => {
  await everyCut(
    program('process.env.CUT_FROM = "restoring.json"; await done.revert();'),
    "never",
    async (at, run) => {
      await finishRestore(home);
      const where = `cut ${at}: ${run.said}`;
      // Before it was written down, the restore holds.
      if (at > 1) assert.equal(isWhole(where), "now", where);
      else isWhole(where);
    },
    "kill",
    fresh,
  );
});

test("with no room, everything is as it was", async () => {
  await everyCut(
    program(),
    "restoring.json",
    async (at, run: Cut) => {
      const full = /ENOSPC/.test(run.said);
      if (full) await finishRestore(home);
      const where = `full from ${at}: ${run.said}`;
      assert.equal(isWhole(where), full ? "now" : "then", where);
    },
    "full",
    fresh,
  );
});

test("what a Core began in an empty folder meanwhile is kept too", async () => {
  await everyCut(
    program(),
    "restoring.json",
    async () => {
      if (existsSync(data.root)) return finishRestore(home);
      mkdirSync(data.root);
      writeFileSync(join(data.root, "note"), "between");
      await finishRestore(home);
      assert.deepEqual(said(), all("then"));
      const between = kept().find((name) => name.includes("-between-")) ?? "";
      assert.equal(
        readFileSync(join(beside, between, "note"), "utf8"),
        "between",
      );
    },
    "kill",
    fresh,
  );
});

test("cut off again while the rest is done, it is still done later", async () => {
  // Every third change of the first, and what finishes that at each one.
  for (const taking of [false, true]) {
    const code = program(
      taking ? 'process.env.CUT_FROM = "restoring"; await done.revert();' : "",
    );
    const from = taking ? "never" : "restoring.json";
    let last = false;
    for (let first = 1; !last; first += 3)
      await everyCut(
        finish,
        "restor",
        async (at, run) => {
          await finishRestore(home);
          isWhole(`cut ${first}, then ${at}: ${run.said}`);
        },
        "kill",
        async () => {
          await fresh();
          last = (await cutAt(code, from, first)).signal === null;
        },
      );
  }
});

test("the owner's folder may be on another disk", async (t) => {
  const shared = "/dev/shm";
  if (!existsSync(shared) || statSync(shared).dev === statSync(base).dev)
    return t.skip("there is no other disk here");
  const other = mkdtempSync(join(shared, "ws-restore-"));
  try {
    const far = dataFolderAt(join(other, "Workstation"));
    mkdirSync(far.root);
    writeFileSync(join(far.root, "note"), "far");
    const done = await (await prepareRestore(file, home, far)).swap();
    assert.equal(readFileSync(join(far.root, "note"), "utf8"), "then");
    await done.revert();
    assert.equal(readFileSync(join(far.root, "note"), "utf8"), "far");
    assert.deepEqual(said(), all("now"));

    // Cut off in the middle of taking away what was copied back.
    const { signal } = await cutAt(
      `import fs from "node:fs";
       import { syncBuiltinESMExports } from "node:module";
       const { rm } = fs.promises;
       fs.promises.rm = async (path, options) => {
         if (!fs.existsSync(path + "/studios/one")) return rm(path, options);
         if (!/-before-restore-|-undone/.test(path)) return rm(path, options);
         await rm(path + "/studios/one", { recursive: true });
         process.kill(process.pid, "SIGKILL");
       };
       syncBuiltinESMExports();
       ${program("await done.revert();").replaceAll(JSON.stringify(data.root), JSON.stringify(far.root))}`,
      "never",
      0,
    );
    assert.equal(signal, "SIGKILL");
    await finishRestore(home);
    assert.equal(readFileSync(join(far.root, "note"), "utf8"), "far");
    assert.deepEqual(said(), all("now"));
    assert.deepEqual(readdirSync(other), ["Workstation"]);

    // And at every change, on the way in and while it is taken back.
    for (const [after, time] of [
      ["", "then"],
      ['process.env.CUT_FROM = "restoring"; await done.revert();', "far"],
    ] as const)
      await everyCut(
        program(after).replaceAll(
          JSON.stringify(data.root),
          JSON.stringify(far.root),
        ),
        time === "then" ? "restoring.json" : "never",
        async (at, run) => {
          const where = `${time}, cut ${at}: ${run.said}`;
          await finishRestore(home);
          const now = readFileSync(join(far.root, "note"), "utf8");
          if (at > 1) assert.equal(now, time, where);
          assert.deepEqual(
            said().slice(1),
            all(now === "then" ? "then" : "now").slice(1),
            where,
          );
        },
        "kill",
        async () => {
          await fresh();
          rmSync(other, { recursive: true });
          mkdirSync(far.root, { recursive: true });
          writeFileSync(join(far.root, "note"), "far");
        },
      );
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("a full disk, and cut off while the restore is taken back: that is done later", async () => {
  // The last copy has no room, and then each change is the last one.
  await everyCut(
    `import fs from "node:fs";
     import { syncBuiltinESMExports } from "node:module";
     const { cp } = fs.promises;
     fs.promises.cp = async (from, to, options) => {
       if (!String(to).includes("studios")) return cp(from, to, options);
       process.env.CUT_FROM = "restoring";
       throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
     };
     syncBuiltinESMExports();
     ${program()}`,
    "never",
    async (at, run) => {
      await finishRestore(home);
      if (at > 0) assert.equal(isWhole(`cut ${at}: ${run.said}`), "now");
      else isWhole(`cut ${at}: ${run.said}`);
    },
    "kill",
    fresh,
  );
});

test("each step is on the disk before the one that relies on it", async () => {
  const changes = await changesOf(program("await done.revert();"));
  const find = (what: string, match: RegExp, from = 0) => {
    const at = changes.findIndex(
      ([name, ...paths], index) =>
        index >= from && name === what && match.test(paths.join(" ")),
    );
    assert.ok(at >= 0, `no ${what} ${match} after ${from}`);
    return at;
  };
  const inOrder = (...steps: [string, RegExp][]) => {
    let at = -1;
    for (const [what, match] of steps) at = find(what, match, at + 1);
    return at;
  };
  const note = find("rename", /tmp .*restoring\.json$/);
  const stage = /\.restoring-[^/]+/.source;
  // All that was unpacked, before the note.
  for (const path of [
    "Workstation/note",
    "Workstation",
    "machine/usage-days.json",
    "machine/studios/one/code",
  ])
    assert.ok(find("flush", new RegExp(`${stage}/${path}$`)) < note, path);
  assert.ok(find("flush", new RegExp(`${stage}$`)) < note);
  const gone = find("rm", /restoring\.json$/, note);
  // The note, both folders in their places, and what was copied, before the note goes; that before the unpacked rest.
  const after = inOrder(
    ["rename", /tmp .*restoring\.json$/],
    ["flush", /core$/],
    ["rename", /-before-restore-/],
    ["rename", new RegExp(`${stage}/Workstation .*Workstation$`)],
    ["flush", /mine$/],
    ["flush", /usage-days\.json\.part$/],
    ["rename", /usage-days\.json\.part/],
    ["flush", /core$/],
    ["flush", /machine\/studios\/one\/code$/],
    ["rm", /restoring\.json$/],
    ["flush", /core$/],
    ["rm", new RegExp(`${stage}$`)],
  );
  assert.ok(gone < after);
  // Taken back: the note by a rename, which needs no room, and what is dropped only after its place is taken.
  let at = find("rename", /restoring-undo\.json .*restoring\.json$/, after);
  for (const [what, match] of [
    ["flush", /core$/],
    ["rename", /-before-restore-[^/]+\/machine\/usage-days/],
    ["flush", /core$/],
    ["rename", /-before-restore-[^/]+\/machine .*-undone-machine$/],
    ["rename", /-before-restore-[^/]+ .*Workstation$/],
    ["flush", /mine$/],
    ["rm", /-undone$/],
    ["rm", /restoring\.json$/],
    ["flush", /core$/],
  ] as [string, RegExp][])
    at = find(what, match, at + 1);
});

/** Cuts a restore off where the owner's folder is away, and leaves it so. */
async function cutBetween(): Promise<void> {
  const found = new Error("away");
  await assert.rejects(
    everyCut(
      program(),
      "restoring.json",
      async () => {
        if (!existsSync(data.root)) throw found;
        await finishRestore(home);
      },
      "kill",
      fresh,
    ),
    found,
  );
}

/** Core on this data, until it runs or has ended. */
async function startsCore(): Promise<boolean> {
  // One that was stopped as soon as it wrote this may not have taken it away.
  rmSync(home.running, { force: true });
  const core = spawn(
    process.execPath,
    [fileURLToPath(new URL("../../main.ts", import.meta.url)), "--port", "0"],
    {
      env: {
        ...process.env,
        WORKSTATION_HOME: home.root,
        WORKSTATION_DATA: data.root,
        WORKSTATION_SCRIPTED: "1",
      },
      stdio: "ignore",
    },
  );
  const ended = new Promise((done) => core.once("exit", done));
  for (
    let tries = 0;
    !existsSync(home.running) && core.exitCode === null && tries < 300;
    tries++
  )
    await delay(100);
  const runs = existsSync(home.running);
  core.kill("SIGTERM");
  await ended;
  return runs;
}

test("Core finishes it before it opens anything", async () => {
  await cutBetween();
  assert.equal(existsSync(data.root), false);
  assert.equal(await startsCore(), true, "Core started");
  assert.equal(readFileSync(join(data.root, "note"), "utf8"), "then");
});

test("without what was unpacked Core never begins on an empty folder, and it says what to do", async () => {
  await cutBetween();
  const [stage = ""] = readdirSync(beside).filter((name) =>
    name.includes(".restoring-"),
  );
  rmSync(join(beside, stage), { recursive: true });
  for (let times = 0; times < 2; times++) {
    assert.equal(await startsCore(), false, "Core stays off");
    assert.equal(existsSync(data.root), false);
  }
  const told = (await startApp(home)) ?? "";
  assert.match(told, /what it still needs is gone.*whole, in .*-before-/);
  // As it says.
  execFileSync("sh", ["-c", told.slice(told.indexOf("mv "))]);
  await finishRestore(home);
  assert.equal(isWhole("taken back"), "now");

  // With nothing of it left either.
  await cutBetween();
  rmSync(beside, { recursive: true });
  assert.equal(await startsCore(), false, "Core stays off");
  assert.match((await startApp(home)) ?? "", /Put one of them back/);
  await fresh();
  await finishRestore(home);
  assert.equal(isWhole("put back by hand"), "now");
});

test("it waits while a Core runs", async () => {
  await cutBetween();
  const lock = acquireLock(home.lock);
  await assert.rejects(finishRestore(home), /Another Core/);
  assert.equal(existsSync(data.root), false);
  lock.release();
  await finishRestore(home);
  assert.deepEqual(said(), all("then"));
});
