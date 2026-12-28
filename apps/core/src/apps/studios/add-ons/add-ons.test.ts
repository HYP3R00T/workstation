// Add-ons from a link, in a running Core, with repositories on this computer in place of a site: what a look shows, that
// only what was shown is installed, and what an add-on made to do harm gets.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AddOnLook, StudioInfo, StudioList } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { sourceOf } from "./link.ts";

let s: ScriptedCore;
let base: string;
let marker: string;

const git = (folder: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd: folder, stdio: "pipe" },
  ).toString();

async function write(folder: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
  }
}
const commit = (folder: string) => {
  git(folder, "add", "-A", "-f");
  git(folder, "commit", "-qm", "x", "--no-verify");
};
const manifest = (id: string, more: object = {}) =>
  JSON.stringify({ id, name: id, api: 1, version: "1.0.0", ...more });
const CORE = `export default function activate(ctx: any) {
  ctx.routes.get("/hi", () => "one");
}\n`;

async function repository(name: string, files: Record<string, string>) {
  const folder = join(base, name);
  await mkdir(folder);
  git(folder, "init", "-q", "-b", "main");
  await write(folder, files);
  commit(folder);
  return { folder, link: `file://${folder}` };
}
const look = (link: string) =>
  s.request<AddOnLook & { error?: string }>("POST", "/api/add-ons/look", {
    link,
  });
const install = (mark: string) =>
  s.request<StudioInfo & { error?: string }>("POST", "/api/add-ons", { mark });
const lookAgain = (id: string) =>
  s.request<{ look?: AddOnLook; error?: string }>(
    "POST",
    `/api/studios/${id}/update/look`,
  );
const listed = async () =>
  (await s.request<StudioList>("GET", "/api/studios")).body.studios;
const place = (id: string) => join(s.core.data.studioCode, id);
const refused = async (link: string, why: RegExp) => {
  const { status, body } = await look(link);
  assert.ok(status === 400 || status === 404);
  assert.match(body.error ?? "", why);
};

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "workstation-links-"));
  marker = join(base, "ran");
  s = await scriptedCore({ studios: { watch: false, localLinks: true } });
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});

test("a link names a repository, a branch and a folder, and nothing else", () => {
  const hub = "https://github.com/a/b.git";
  assert.deepEqual(sourceOf("a/b"), { url: hub });
  assert.deepEqual(sourceOf("https://github.com/a/b.git"), { url: hub });
  assert.deepEqual(sourceOf("https://github.com/a/b/tree/v2/add/one/"), {
    url: hub,
    ref: "v2",
    path: "add/one",
  });
  assert.deepEqual(sourceOf("https://gitlab.com/g/h/b/-/tree/main/one"), {
    url: "https://gitlab.com/g/h/b.git",
    ref: "main",
    path: "one",
  });
  for (const link of [
    "file:///etc",
    "http://github.com/a/b",
    "ssh://git@github.com/a/b",
    "ext::sh -c touch% /tmp/x",
    "git@github.com:a/b",
    "--upload-pack=touch /tmp/x",
    "https://name:key@github.com/a/b",
    "https://github.com/a/b/tree/--upload-pack=x",
    "https://github.com/a/b/tree/main/%2e%2e%2fc",
    "https://github.com/",
  ])
    assert.throws(() => sourceOf(link), Error, link);
});

test("it is shown first, then installed as it was shown, updated with its changes, and removed", async () => {
  const { folder, link } = await repository("good", {
    "studio.json": manifest("good", {
      core: "core/index.ts",
      network: ["api.example.com"],
      settings: [{ key: "apiKey", label: "Key", type: "secret" }],
    }),
    "core/index.ts": CORE,
    "old.txt": "old\n",
  });
  const seen = (await look(link)).body;
  assert.deepEqual(seen.asks, ["Reach api.example.com"]);
  assert.equal(seen.runs, true);
  assert.equal(seen.files, 3);
  assert.equal(existsSync(place("good")), false);
  assert.equal((await listed()).length, 0);

  // What is behind the link changes between the look and the yes.
  await write(folder, {
    "core/index.ts": CORE.replaceAll('"one"', '"two"'),
    "new.txt": "new\n",
  });
  await rm(join(folder, "old.txt"));
  commit(folder);
  const made = (await install(seen.mark)).body;
  assert.equal(made.error, undefined);
  assert.equal(made.running, true);
  assert.equal(made.asks?.agreed, true);
  assert.equal(made.from, link);
  const said = () => s.request("GET", "/api/studios/good/api/hi");
  assert.equal((await said()).body, "one");
  // A yes is good once.
  assert.equal((await install(seen.mark)).status, 409);
  assert.equal((await look(link)).status, 409);
  await s.request("PUT", "/api/studios/good/settings", {
    settings: { apiKey: "a-key" },
  });

  const now = (await lookAgain("good")).body.look;
  assert.ok(now);
  assert.deepEqual(now.update?.files, [
    { path: "core/index.ts", kind: "changed" },
    { path: "new.txt", kind: "added" },
    { path: "old.txt", kind: "removed" },
  ]);
  assert.match(now.update?.diff ?? "", /^\+.*"two"/m);
  assert.equal((await said()).body, "one");
  assert.equal((await install(now.mark)).body.error, undefined);
  assert.equal((await said()).body, "two");
  assert.equal(existsSync(join(place("good"), "old.txt")), false);
  assert.equal((await lookAgain("good")).body.look, undefined);

  const gone = await s.request<{ aside: string[] }>(
    "DELETE",
    "/api/studios/good",
  );
  assert.equal(gone.status, 200);
  assert.equal(existsSync(place("good")), false);
  assert.ok(gone.body.aside.every((path) => existsSync(path)));
  assert.deepEqual(await listed(), []);
  // Installed again, it starts afresh: no key of before.
  const again = (await look(link)).body;
  const fresh = (await install(again.mark)).body;
  assert.equal(fresh.settings?.[0]?.value, false);
  await s.request("DELETE", "/api/studios/good");
});

test("an update that asks for more is one that says so, and runs only after the yes to it", async () => {
  const { folder, link } = await repository("more", {
    "studio.json": manifest("more", { core: "core/index.ts" }),
    "core/index.ts": CORE,
  });
  await install((await look(link)).body.mark);
  await write(folder, {
    "studio.json": manifest("more", {
      core: "core/index.ts",
      folders: [{ path: "~/Music", write: true }],
    }),
  });
  commit(folder);
  const { look: next } = (await lookAgain("more")).body;
  assert.deepEqual(next?.update?.asksNew, ["Change ~/Music"]);
  const before = (await listed()).find(({ id }) => id === "more");
  assert.equal(before?.asks, undefined);
  const done = (await install(next?.mark ?? "")).body;
  assert.equal(done.asks?.agreed, true);
  assert.equal(done.running, true);

  // Another add-on at the same link is no update of this one.
  await write(folder, { "studio.json": manifest("other") });
  commit(folder);
  const other = await lookAgain("more");
  assert.equal(other.status, 409);
  assert.match(other.body.error ?? "", /another add-on/);
});

test("changes made here are told of, and put aside rather than lost", async () => {
  const { folder, link } = await repository("mine", {
    "studio.json": manifest("mine"),
    "a.txt": "theirs\n",
  });
  await install((await look(link)).body.mark);
  await writeFile(join(place("mine"), "a.txt"), "mine\n");
  await write(folder, { "a.txt": "theirs, newer\n" });
  commit(folder);
  const next = (await lookAgain("mine")).body.look;
  assert.match(next?.notes.join() ?? "", /changed here/);
  await install(next?.mark ?? "");
  const kept = join(s.core.data.studioCode, ".replaced");
  const [old = ""] = (await readdir(kept)).filter((name) =>
    name.startsWith("mine-"),
  );
  assert.equal(await readFile(join(kept, old, "a.txt"), "utf8"), "mine\n");
});

test("a link to elsewhere, in it or in its place, is refused", async () => {
  const bad = await repository("linked", { "studio.json": manifest("linked") });
  await symlink("/etc", join(bad.folder, "data"));
  commit(bad.folder);
  await refused(bad.link, /holds a link, data/);

  const itself = await repository("itself", { "x.json": manifest("itself") });
  await symlink("x.json", join(itself.folder, "studio.json"));
  commit(itself.folder);
  await refused(itself.link, /holds a link/);

  // Another repository inside, whose address git would follow.
  const holds = await repository("holds", { "studio.json": manifest("holds") });
  const at = git(bad.folder, "rev-parse", "HEAD").trim();
  await write(holds.folder, {
    ".gitmodules": `[submodule "x"]\n\tpath = x\n\turl = file://${bad.folder}\n`,
  });
  git(holds.folder, "add", ".gitmodules");
  git(holds.folder, "update-index", "--add", "--cacheinfo", `160000,${at},x`);
  git(holds.folder, "commit", "-qm", "x");
  await refused(holds.link, /another repository, x/);

  // Its folder here is swapped for a link before an update reads it.
  const swapped = await repository("swapped", {
    "studio.json": manifest("swapped"),
  });
  await install((await look(swapped.link)).body.mark);
  const away = join(base, "away");
  await rename(place("swapped"), away);
  await symlink(away, place("swapped"));
  await write(swapped.folder, { "a.txt": "x" });
  commit(swapped.folder);
  const { status, body } = await lookAgain("swapped");
  assert.equal(status, 409);
  assert.match(body.error ?? "", /link to somewhere else/);
});

test("a name that leads out of its folder is refused", async () => {
  const { folder } = await repository("names", {
    "studio.json": manifest("names"),
  });
  const blob = git(folder, "rev-parse", "HEAD:studio.json").trim();
  // git itself will not make such a tree by its own commands, so it is made by hand.
  const evil = execFileSync(
    "git",
    ["hash-object", "-t", "tree", "-w", "--stdin", "--literally"],
    {
      cwd: folder,
      input: Buffer.concat([
        Buffer.from("100644 ../outside\0"),
        Buffer.from(blob, "hex"),
        Buffer.from("100644 studio.json\0"),
        Buffer.from(blob, "hex"),
      ]),
    },
  )
    .toString()
    .trim();
  const top = git(folder, "commit-tree", evil, "-m", "x").trim();
  git(folder, "update-ref", "refs/heads/main", top);
  const { status } = await look(`file://${folder}`);
  assert.equal(status, 400);
  assert.equal(existsSync(join(s.core.data.studioCode, "outside")), false);
});

test("nothing in it runs by being fetched or installed", async () => {
  const run = `touch ${marker}`;
  const { folder, link } = await repository("scripts", {
    "studio.json": manifest("scripts"),
    "package.json": JSON.stringify({
      scripts: { preinstall: run, postinstall: run, prepare: run },
      dependencies: { "left-out": "1.0.0" },
    }),
    ".gitattributes": "* filter=evil diff=evil\n",
    ".npmrc": "ignore-scripts=false\n",
    ".husky/post-checkout": `#!/bin/sh\n${run}\n`,
  });
  // What the repository's own folder says is for its owner, not for who fetches it.
  git(folder, "config", "filter.evil.smudge", run);
  git(folder, "config", "diff.evil.textconv", run);
  const hook = join(folder, ".git/hooks/post-checkout");
  await mkdir(dirname(hook), { recursive: true });
  await writeFile(hook, `#!/bin/sh\n${run}\n`);
  await chmod(hook, 0o755);
  const seen = (await look(link)).body;
  assert.match(seen.notes.join(" "), /scripts to run at installation/);
  assert.match(seen.notes.join(" "), /does not bring.*left-out/);
  await install(seen.mark);
  await write(folder, { "a.txt": "x\n" });
  commit(folder);
  const next = (await lookAgain("scripts")).body.look;
  await install(next?.mark ?? "");
  assert.equal(existsSync(join(place("scripts"), "a.txt")), true);
  assert.equal(existsSync(join(place("scripts"), "node_modules")), false);
  assert.equal(existsSync(marker), false);
});

test("it cannot take the place of a studio that is there, or of its data", async () => {
  await write(place("taken"), { "studio.json": manifest("taken") });
  await s.request("PUT", "/api/studio-folders", { folders: [] });
  const { link } = await repository("taken", {
    "studio.json": manifest("taken", { core: "core/index.ts" }),
    "core/index.ts": CORE,
  });
  const { status, body } = await look(link);
  assert.equal(status, 409);
  assert.match(body.error ?? "", /already a studio taken/);
  // One that did not come from a link has no update, and removing it leaves its folder where it is, still not free.
  assert.equal((await lookAgain("taken")).status, 400);
  const removed = await s.request("DELETE", "/api/studios/taken");
  assert.deepEqual(removed.body, { aside: [] });
  assert.equal(existsSync(place("taken")), true);
  assert.match((await look(link)).body.error ?? "", /already something at/);

  const data = join(s.core.data.studioData, "heir");
  await write(data, { "secret.txt": "from before" });
  const heir = await repository("heir", {
    "studio.json": manifest("heir", { core: "core/index.ts" }),
    "core/index.ts": CORE,
  });
  const seen = (await look(heir.link)).body;
  assert.match(seen.notes.join(), /left data/);
  await install(seen.mark);
  assert.equal(existsSync(join(data, "secret.txt")), false);
});

test("an agent's install, update and removal each wait for the person's yes to what it is", async () => {
  const { folder, link } = await repository("asked", {
    "studio.json": manifest("asked", {
      core: "core/index.ts",
      network: ["api.example.com"],
    }),
    "core/index.ts": CORE,
  });
  const id = (await s.workspace()).coordinator;
  assert.ok(id);
  const answer = async (value: boolean) => {
    const card = await until(async () =>
      (await s.workspace()).questions?.find((item) => item.state === "pending"),
    );
    await s.request("POST", `/api/conversations/${id}/answer`, {
      callId: card.callId,
      answer: { outcome: "answered", value },
    });
    return `${card.question.title}\n${card.question.message}`;
  };
  const no = s.tool(id, "studios", { action: "install", link });
  assert.match(
    await answer(false),
    /Install asked\?[\s\S]*Reach api.example.com/,
  );
  assert.match((await no).text, /did not agree/);
  assert.equal(existsSync(place("asked")), false);

  const yes = s.tool(id, "studios", { action: "install", link });
  // It changes while the card waits: what the card showed is what comes.
  await until(async () =>
    (await s.workspace()).questions?.find((item) => item.state === "pending"),
  );
  await write(folder, { "later.txt": "x\n" });
  commit(folder);
  await answer(true);
  assert.match((await yes).text, /asked {2}"asked" {2}running/);
  assert.equal(existsSync(join(place("asked"), "later.txt")), false);

  const newer = s.tool(id, "studios", { action: "update", id: "asked" });
  assert.match(await answer(true), /Update asked\?[\s\S]*later.txt \(added\)/);
  await newer;
  assert.equal(existsSync(join(place("asked"), "later.txt")), true);
  const same = await s.tool(id, "studios", { action: "update", id: "asked" });
  assert.match(same.text, /up to date/);

  const gone = s.tool(id, "studios", { action: "remove", id: "asked" });
  await answer(true);
  assert.match((await gone).text, /Put aside/);
  assert.equal(existsSync(place("asked")), false);
});

test("what is no add-on, or not there, says so", async () => {
  const { link } = await repository("many", {
    "one/studio.json": manifest("one"),
  });
  assert.equal((await look(`${link}#one`)).body.id, "one");
  await refused(
    (await repository("bare", { "a.txt": "a" })).link,
    /it has no studio.json/,
  );
  await refused(`file://${join(base, "nowhere")}`, /no such repository/);
  await refused(
    (
      await repository("later", {
        "studio.json": manifest("later", { api: 99 }),
      })
    ).link,
    /Update Workstation/,
  );
});
