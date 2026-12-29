// A file that cannot be read never stops Core with an error nobody understands, and nothing writes over what it held.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { silentLogger } from "./base/logging/logger.ts";
import {
  type DataFolder,
  dataUserHome,
  type Home,
  resolveDataFolder,
  resolveHome,
} from "./base/storage/home.ts";
import { DamagedFile } from "./base/storage/json-file.ts";
import { startCore } from "./core.ts";
import { coreProcess } from "./testing/core-process.ts";

const CUT = '{ "values": { "a": "kept-by-the-owner';

let home: Home;
let data: DataFolder;
let warned: string[];

beforeEach(async () => {
  home = resolveHome(mkdtempSync(join(tmpdir(), "ws-damaged-")));
  data = await resolveDataFolder(home, dataUserHome(home), undefined);
  warned = [];
});
afterEach(() => rmSync(home.root, { recursive: true, force: true }));

const start = () =>
  startCore({
    scripted: true,
    home: home.root,
    port: 0,
    log: { ...silentLogger, warn: (message) => warned.push(message) },
  });

function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

test("settings, sign-ins and lists that are damaged are set aside, and Core starts without them", async () => {
  // The owner's folder is in use, so that it is clear which one it is.
  await (await start()).close();
  const damaged = [
    data.preferences,
    home.localPreferences,
    home.sessions,
    home.ownProviders,
    home.computers,
    home.yeses,
    home.hooks,
    home.servers,
    home.serverSignIns,
    home.limits,
    home.usageDays,
    home.spending,
    home.subscriptions,
    home.widgets,
    data.schedules,
    data.studioConfig,
    data.marker,
  ];
  for (const path of damaged) put(path, CUT);
  await (await start()).close();
  for (const path of damaged) {
    assert.equal(readFileSync(`${path}.unread`, "utf8"), CUT, path);
    assert.ok(
      warned.some((line) => line.startsWith(`${path} is damaged`)),
      path,
    );
  }
  assert.ok(!warned.join().includes("kept-by-the-owner"));
});

test("secrets and keys that are damaged stop the start, and stay as they are", async () => {
  for (const file of [
    "secrets",
    "secretsKey",
    "credentials",
    "media",
  ] as const) {
    const path = home[file];
    put(path, CUT);
    await assert.rejects(
      start(),
      (error) =>
        error instanceof DamagedFile &&
        error.message.startsWith(`${path} is damaged`) &&
        !error.message.includes("kept-by-the-owner"),
    );
    assert.equal(readFileSync(path, "utf8"), CUT);
    rmSync(path);
  }
});

test("damaged settings that name the owner's folder stop the start: another folder would look empty", async () => {
  const text = '{ "values": { "workstation.folder": "/some';
  put(home.localPreferences, text);
  await assert.rejects(start(), DamagedFile);
  assert.equal(readFileSync(home.localPreferences, "utf8"), text);
  assert.ok(!existsSync(data.root));
});

test("the program says in one line which file it is, and ends", async () => {
  put(home.secrets, CUT);
  const core = coreProcess(home.root);
  assert.equal(await core.ended, 1);
  assert.match(core.output(), /^core: .*secrets\.json is damaged\. .*backup/m);
  assert.doesNotMatch(core.output(), /SyntaxError|kept-by-the-owner/);
});
