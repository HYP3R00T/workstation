import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Project, StudioList, Workspace } from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { client, signIn } from "../testing/helpers.ts";
import {
  type DataFolder,
  dataFolderAt,
  type Home,
  resolveHome,
} from "./home.ts";
import { movedPaths, moveToLayout } from "./layout.ts";

const HELLO = fileURLToPath(
  new URL("../studios/fixtures/hello", import.meta.url),
);
let base: string;
let home: Home;
let data: DataFolder;
let old: { code: string; data: string };

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-layout-"));
  home = resolveHome(join(base, "machine"));
  data = dataFolderAt(join(base, "Workstation"));
  old = {
    code: join(data.root, "studio-code"),
    data: join(data.root, "studios"),
  };
  await mkdir(home.core, { recursive: true });
});
afterEach(() => rm(base, { recursive: true, force: true }));

/** The folder as a Workstation before this layout left it, with a studio like one an agent made. */
async function before(): Promise<void> {
  const code = join(old.code, "hello");
  const kept = join(old.data, "hello");
  await cp(HELLO, code, { recursive: true });
  await mkdir(join(code, "scripts"), { recursive: true });
  await writeFile(join(code, "scripts", "build.py"), "print('resume')\n");
  await writeFile(join(code, "AGENTS.md"), "How it is made.\n");
  await mkdir(join(code, "node_modules", "big"), { recursive: true });
  await symlink("AGENTS.md", join(code, "NOTES.md"));
  await mkdir(join(kept, "media"), { recursive: true });
  await writeFile(join(kept, "media", "cv.pdf"), "a pdf");
  const db = new DatabaseSync(join(kept, "data.sqlite"));
  db.exec("CREATE TABLE jobs (name TEXT); INSERT INTO jobs VALUES ('one')");
  db.close();
  await mkdir(data.settings, { recursive: true });
  await writeFile(
    data.studioConfig,
    JSON.stringify({
      enabled: { hello: true },
      folders: [join(old.code, "hello", "more"), "/elsewhere/studio"],
      madeIn: { hello: 12 },
      settings: { hello: { folder: join(old.data, "hello", "media") } },
    }),
  );
  await mkdir(join(code, "more"));
  await writeFile(data.marker, JSON.stringify({ layout: 1, computers: ["a"] }));
  await writeFile(join(data.root, ".gitignore"), "# mine\nstate/\nsecret/\n");
}

const jobs = (path: string) => {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare("SELECT name FROM jobs").all().length;
  } finally {
    db.close();
  }
};
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

test("the old folders move with everything in them, and a copy is kept", async () => {
  await before();
  const moved = await moveToLayout(home, data);
  assert.deepEqual(moved?.folders, [
    "studio-code to studio",
    "studios to data",
  ]);
  assert.deepEqual(moved?.left, []);
  assert.ok(!existsSync(old.code) && !existsSync(old.data));
  const code = join(data.studioCode, "hello");
  for (const file of ["scripts/build.py", "AGENTS.md", "NOTES.md", "more"])
    assert.ok(existsSync(join(code, file)), file);
  assert.equal(jobs(join(data.studioData, "hello", "data.sqlite")), 1);
  const config = json(data.studioConfig);
  assert.deepEqual(config.folders, [join(code, "more"), "/elsewhere/studio"]);
  assert.equal(
    config.settings.hello.folder,
    join(data.studioData, "hello", "media"),
  );
  assert.deepEqual(config.madeIn, { hello: 12 });
  assert.deepEqual(json(data.marker), { layout: 2, computers: ["a"] });
  const ignore = readFileSync(join(data.root, ".gitignore"), "utf8").split(
    "\n",
  );
  for (const line of ["# mine", "secret/", "data/", "conversations/", ".env"])
    assert.ok(ignore.includes(line), line);
  assert.equal(ignore.filter((line) => line === "state/").length, 1);

  const copy = moved?.copy ?? "";
  assert.equal(jobs(join(copy, "studios", "hello", "data.sqlite")), 1);
  assert.ok(existsSync(join(copy, "studio-code", "hello", "AGENTS.md")));
  assert.ok(!existsSync(join(copy, "studio-code", "hello", "node_modules")));
  assert.equal(json(join(copy, "workstation.json")).layout, 1);
  // Once only.
  assert.equal(await moveToLayout(home, data), undefined);
});

test("a move that was cut off goes on, and nothing at the new place is written over", async () => {
  await before();
  await mkdir(join(data.studioCode, "hello"), { recursive: true });
  await writeFile(join(data.studioCode, "hello", "AGENTS.md"), "Newer.\n");
  await mkdir(join(old.code, "second"));
  await rm(old.data, { recursive: true });
  const moved = await moveToLayout(home, data);
  assert.deepEqual(moved?.left, [join(old.code, "hello")]);
  assert.ok(existsSync(join(data.studioCode, "second")));
  assert.deepEqual(readdirSync(old.code), ["hello"]);
  assert.equal(
    readFileSync(join(data.studioCode, "hello", "AGENTS.md"), "utf8"),
    "Newer.\n",
  );
});

test("a path follows its folder, and only when that has moved", async () => {
  await mkdir(join(data.studioCode, "hello"), { recursive: true });
  const kept = { a: [join(old.code, "hello")], b: join(old.data, "hello") };
  const next = movedPaths(kept, data.root);
  assert.deepEqual(next.a, [join(data.studioCode, "hello")]);
  assert.equal(next.b, join(old.data, "hello"), "it is at neither place");
  assert.equal(movedPaths(next, data.root), next, "nothing to change");
  // One the owner makes later under the old name is theirs.
  await mkdir(join(old.code, "hello"), { recursive: true });
  assert.equal(movedPaths(kept, data.root), kept);
});

test("a studio from before runs on after the move: on, in its project, with its conversations and data", async () => {
  const start = () =>
    startCore({
      ...{ scripted: true, port: 0, log: silentLogger, home: home.root },
      ...{
        data: data.root,
        studios: { shipped: join(base, "none"), watch: false },
      },
    });
  await cp(HELLO, join(data.studioCode, "hello"), { recursive: true });
  let core: RunningCore = await start();
  let cookie = await signIn(core.url, core.home.token);
  const request = client(() => ({ url: core.url, cookie }));
  const studio = async () =>
    (await request<StudioList>("GET", "/api/studios")).body.studios.find(
      ({ id }) => id === "hello",
    );
  const project = async (): Promise<Project | undefined> =>
    (await request<Workspace>("GET", "/api/workspace")).body.projects.find(
      (item) => item.studio === "hello",
    );
  try {
    await request("PUT", "/api/studios/hello", { enabled: true });
    await request("POST", "/api/studios/hello/api/count");
    await request("POST", "/api/studios/hello/api/ask", {
      key: "k",
      text: "Hi",
    });
    const id = (await project())?.id;
    assert.ok(id);
    await core.close();
    // As the Workstation before this one had it.
    await rename(data.studioCode, old.code);
    await rename(data.studioData, old.data);
    await writeFile(data.marker, JSON.stringify({ layout: 1 }));
    const store = new DatabaseSync(data.durable);
    for (const { name } of store
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[])
      for (const { name: column } of store
        .prepare(`PRAGMA table_info("${name}")`)
        .all() as { name: string }[])
        store.exec(
          `UPDATE "${name}" SET "${column}" = replace("${column}", '${join(data.studioCode, "hello")}', '${join(old.code, "hello")}') WHERE typeof("${column}") = 'text'`,
        );
    store.close();

    core = await start();
    cookie = await signIn(core.url, core.home.token);
    const now = await studio();
    assert.equal(now?.enabled, true);
    assert.equal(now?.running, true, now?.error);
    const theirs = await project();
    assert.equal(theirs?.id, id);
    assert.equal(theirs?.folders[0], join(data.studioCode, "hello"));
    assert.equal(json(join(data.studioData, "hello", "count.json")), 1);
  } finally {
    await core.close();
  }
});
