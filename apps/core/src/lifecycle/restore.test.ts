// A restore that is cut off, as by a power cut, or for which there is no room: at every change it makes to the disk. The
// data is then all from the backup or all as it was, and what it replaced is kept.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { dataFolderAt, resolveHome } from "../storage/home.ts";
import { acquireLock } from "../storage/lock.ts";
import { type Cut, everyCut } from "../testing/cut-off.ts";
import { makeBackup } from "./backup.ts";
import { finishRestore } from "./restore.ts";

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
const said = () => PLACES.map((path) => readFileSync(path, "utf8"));
const kept = () =>
  readdirSync(beside).filter((name) => name.includes("-before-restore-"));

const all = (text: string) => PLACES.map(() => text);
const program = (after = "") => `
  import { prepareRestore } from ${JSON.stringify(new URL("./restore.ts", import.meta.url).href)};
  import { dataFolderAt, resolveHome } from ${JSON.stringify(new URL("../storage/home.ts", import.meta.url).href)};
  const ready = await prepareRestore(${JSON.stringify(file)}, resolveHome(${JSON.stringify(home.root)}), dataFolderAt(${JSON.stringify(data.root)}));
  const done = await ready.swap();
  ${after}`;

const fresh = async () => {
  rmSync(beside, { recursive: true, force: true });
  put("now");
  // Only there now: a restore leaves it out, and going back brings it again.
  writeFileSync(join(data.root, "later"), "later");
};

before(async () => {
  mkdirSync(home.core, { recursive: true });
  put("then");
  file = await makeBackup({ home, data, into: join(base, "backups") });
});
beforeEach(fresh);
after(() => rmSync(base, { recursive: true, force: true }));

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

test("Core finishes it before it opens anything", async () => {
  await cutBetween();
  assert.equal(existsSync(data.root), false);
  const core = spawn(
    process.execPath,
    [fileURLToPath(new URL("../main.ts", import.meta.url)), "--port", "0"],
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
  try {
    for (let tries = 0; !existsSync(home.running) && tries < 300; tries++)
      await delay(100);
    assert.equal(existsSync(home.running), true, "Core started");
    assert.equal(readFileSync(join(data.root, "note"), "utf8"), "then");
  } finally {
    core.kill("SIGTERM");
    await new Promise((done) => core.once("exit", done));
  }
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
