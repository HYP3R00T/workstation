// A whole backup and restore on a throwaway copy: conversations, files, settings and secrets come back, what was there
// is kept, and a damaged or newer backup is refused before anything changes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SecretInfo, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import { client, signIn } from "../../testing/helpers.ts";
import { checkBackup, listBackups, makeBackup } from "./backup.ts";
import { prepareRestore } from "./restore.ts";

let base: string;
let into: string;
let core: RunningCore;
let request: ReturnType<typeof client>;

const start = async () => {
  core = await startCore({
    scripted: true,
    home: join(base, "machine"),
    port: 0,
    log: silentLogger,
    picker: null,
    opener: null,
  });
  const cookie = await signIn(core.url, core.home.token);
  request = client(() => ({ url: core.url, cookie }));
};
const titles = async () =>
  (await request<Workspace>("GET", "/api/workspace")).body.conversations.map(
    (item) => item.title,
  );
const secrets = async () =>
  (
    await request<{ secrets: SecretInfo[] }>("GET", "/api/secrets")
  ).body.secrets.map((item) => item.name);
const root = () => core.data.root;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "workstation-backup-"));
  into = join(base, "backups");
  await start();
});
afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("everything comes back, and what was there is kept", async () => {
  await request("POST", "/api/conversations", { title: "Before" });
  await request("PUT", "/api/secrets/MY_TOKEN", { value: "secret-value-1" });
  await mkdir(join(root(), "projects/one/node_modules/x"), { recursive: true });
  await mkdir(join(root(), "projects/one/empty"));
  await writeFile(join(root(), "projects/one/node_modules/x/i.js"), "x");
  await writeFile(join(root(), "projects/one/a file\nwith a line.txt"), "one");
  await writeFile(join(root(), "projects/one/-T"), "not an option");
  await symlink("empty", join(root(), "projects/one/link"));
  const past = { when: { kind: "once" }, nextAt: 1, enabled: true };
  const rest = { when: { kind: "daily" }, nextAt: 1, enabled: true };
  const schedules = join(root(), "settings/schedules.json");
  await writeFile(schedules, JSON.stringify({ schedules: [past, rest] }));
  // A studio's database, open and not yet written into its main file.
  await mkdir(join(root(), "studios/one"), { recursive: true });
  const db = new DatabaseSync(join(root(), "studios/one/data.sqlite"));
  db.exec(
    "PRAGMA journal_mode = WAL; CREATE TABLE t(a); INSERT INTO t VALUES (7)",
  );
  // While Core runs.
  const { home, data } = core;
  const file = await makeBackup({ home, data, into });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(into), [file.split("/").at(-1)]);

  const listed = execFileSync("tar", ["-tzf", file], { encoding: "utf8" });
  assert.match(listed, /machine\/secrets\.json/);
  for (const never of [
    /secrets\.key/,
    /credentials/,
    /token/,
    /sessions/,
    /node_modules/,
    /core\.lock/,
  ])
    assert.doesNotMatch(listed, never);
  const all = execFileSync("tar", ["-xzOf", file], {
    maxBuffer: 256 * 1024 * 1024,
  });
  assert.equal(all.includes("secret-value-1"), false, "secrets stay encrypted");

  assert.match(listed, /studios\/one\/data\.sqlite\n/);
  assert.doesNotMatch(listed, /data\.sqlite-/);
  db.exec("DELETE FROM t");
  db.close();
  await request("POST", "/api/conversations", { title: "After" });
  await request("PUT", "/api/secrets/OTHER", { value: "secret-value-2" });
  await writeFile(join(root(), "projects/one/later.txt"), "later");
  assert.ok((await checkBackup(file)).files > 3);
  const ready = await prepareRestore(file, home, data);
  assert.equal((await titles()).includes("After"), true, "nothing yet");
  await core.close();
  const { before: kept, leftOut } = await ready.swap();
  assert.deepEqual(leftOut, []);
  // What was to run once has most likely run since.
  assert.deepEqual(JSON.parse(await readFile(schedules, "utf8")).schedules, [
    { ...past, enabled: false },
    rest,
  ]);
  await start();
  const now = await titles();
  assert.equal(now.includes("Before"), true);
  assert.equal(now.includes("After"), false);
  const notes = new DatabaseSync(join(root(), "studios/one/data.sqlite"));
  assert.equal(notes.prepare("SELECT a FROM t").get()?.a, 7);
  notes.close();
  assert.deepEqual(await secrets(), ["MY_TOKEN"]);
  assert.equal(
    await readFile(
      join(root(), "projects/one/a file\nwith a line.txt"),
      "utf8",
    ),
    "one",
  );
  assert.deepEqual((await readdir(join(root(), "projects/one"))).sort(), [
    "-T",
    "a file\nwith a line.txt",
    "empty",
    "link",
  ]);
  assert.equal(
    await readFile(join(kept, "projects/one/later.txt"), "utf8"),
    "later",
  );
  // And back again, as when Core does not start with it.
  const again = await prepareRestore(file, home, data);
  await core.close();
  const second = await again.swap();
  await second.revert();
  await rm(data.root, { recursive: true });
  execFileSync("mv", [kept, data.root]);
  await start();
  assert.equal((await titles()).includes("After"), true);
});

test("secrets of another computer are left out, and said so", async () => {
  const { home, data } = core;
  const file = await makeBackup({ home, data, into, now: new Date(0) });
  await core.close();
  await rm(home.secretsKey);
  await rm(home.secrets);
  await start();
  await request("PUT", "/api/secrets/NEW_HERE", { value: "v" });
  const ready = await prepareRestore(file, home, data);
  await core.close();
  const { leftOut } = await ready.swap();
  assert.match(leftOut.join(), /another computer/);
  await start();
  assert.deepEqual(await secrets(), ["NEW_HERE"]);
});

test("of many made in one second the newest stay", async () => {
  const { home, data } = core;
  const some = join(base, "one-second");
  const made: string[] = [];
  for (let count = 0; count < 5; count++) {
    made.push(
      await makeBackup({
        ...{ home, data, into: some, now: new Date(0) },
        ...{ kind: "update", keep: 3 },
      }),
    );
    assert.deepEqual(
      (await listBackups(some)).map(({ name }) => join(some, name)),
      made.slice(-3).reverse(),
    );
  }
});

test("a damaged, foreign or newer file is refused and changes nothing", async () => {
  const { home, data } = core;
  const good = await makeBackup({ home, data, into, now: new Date(1000) });
  const beside = async () => (await readdir(join(data.root, ".."))).sort();
  const was = await beside();
  const cut = join(into, "workstation-2000-01-01T00-00-00.tar.gz");
  await writeFile(cut, await readFile(good));
  await truncate(cut, Math.floor((await stat(good)).size / 2));
  await assert.rejects(checkBackup(cut), /damaged/);
  await assert.rejects(prepareRestore(cut, home, data), /damaged/);
  await writeFile(cut, "hello");
  await assert.rejects(checkBackup(cut), /not a backup/);
  const made = join(base, "made");
  await mkdir(made);
  const pack = async (manifest: object) => {
    await writeFile(
      join(made, "manifest.json"),
      JSON.stringify({
        format: 1,
        pi: "0.0.1",
        folder: "x",
        bytes: 1,
        files: 1,
        at: 1,
        ...manifest,
      }),
    );
    execFileSync("tar", ["-czf", cut, "-C", made, "manifest.json"]);
  };
  await pack({ pi: "999.0.0" });
  await assert.rejects(checkBackup(cut), /newer Workstation/);
  await pack({ folder: "../../elsewhere" });
  await assert.rejects(checkBackup(cut), /no Workstation folder/);
  assert.deepEqual(await beside(), was);
  assert.equal(
    (await readdir(into)).some((name) => name.startsWith(".")),
    false,
  );
});

test("only daily backups are thinned out, and never inside what they copy", async () => {
  const { home, data } = core;
  const some = join(base, "some");
  const make = (day: number, daily: boolean) =>
    makeBackup({
      home,
      data,
      into: some,
      kind: daily ? "daily" : undefined,
      keep: 2,
      now: new Date(day * 86_400_000),
    });
  await make(1, false);
  for (const day of [2, 3, 4]) await make(day, true);
  assert.deepEqual(
    (await listBackups(some)).map((item) => [item.at / 86_400_000, item.daily]),
    [
      [4, true],
      [3, true],
      [1, false],
    ],
  );
  await assert.rejects(
    makeBackup({ home, data, into: join(data.root, "backups") }),
    /inside the folder/,
  );
});

test("one of the same second replaces none: it may be a way back", async () => {
  const { home, data } = core;
  const into = join(base, "same-second");
  const make = () => makeBackup({ home, data, into, now: new Date(5000) });
  const first = await make();
  const was = await readFile(first);
  const second = await make();
  assert.notEqual(second, first);
  assert.deepEqual(await readFile(first), was);
  assert.deepEqual(
    (await listBackups(into)).map(({ name }) => join(into, name)),
    [second, first],
  );
});
