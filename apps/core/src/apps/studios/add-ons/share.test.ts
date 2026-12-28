// What a studio's code is checked for before it goes to others, and that only what was shown is in the file.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { ShareLook } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { copyTemplate } from "../folders/create.ts";

let s: ScriptedCore;
let base: string;
const at = (path: string) => join(base, "mine", path);
const look = async () =>
  (await s.request<ShareLook>("GET", "/api/studios/mine/share")).body;
const placesOf = (found: ShareLook, words: RegExp) =>
  found.notes.find((note) => words.test(note.words))?.places;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "workstation-share-test-"));
  s = await scriptedCore({ studios: { watch: false } });
  await copyTemplate(at(""), {
    id: "mine",
    name: "Mine",
    description: "A list",
  });
  await writeFile(at("LICENSE"), "MIT");
  await s.request("PUT", "/api/studio-folders", { folders: [base] });
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});

test("a studio that is ready has nothing to look at, and its file is what was shown", async () => {
  await mkdir(at("node_modules/x"), { recursive: true });
  await writeFile(at("node_modules/x/a.js"), "secret");
  const found = await look();
  assert.deepEqual(found.notes, []);
  assert.ok(found.files.some(({ path }) => path === "studio.json"));
  assert.ok(!found.files.some(({ path }) => path.includes("node_modules")));

  const answer = await fetch(
    `${s.core.url}/api/studios/mine/share/${found.mark}`,
    { headers: { cookie: s.cookie } },
  );
  assert.equal(answer.status, 200);
  const file = join(base, "mine.tar.gz");
  await writeFile(file, Buffer.from(await answer.arrayBuffer()));
  const inside = execFileSync("tar", ["-tzf", file])
    .toString()
    .split("\n")
    .filter((path) => path !== "" && !path.endsWith("/"));
  assert.deepEqual(
    inside.sort(),
    found.files.map(({ path }) => `mine/${path}`).sort(),
  );

  await writeFile(at("notes.md"), "new");
  assert.equal(
    (await s.request("GET", `/api/studios/mine/share/${found.mark}`)).status,
    409,
  );
  await rm(at("notes.md"));
});

test("keys, private places and addresses are found, with their place and not their value", async () => {
  await s.request("PUT", "/api/secrets/MINE", {
    value: "plain-words-as-a-secret",
  });
  const files = {
    "a.md": "one\nplain-words-as-a-secret",
    "b.md": `x\ny\nghp_${"a1".repeat(15)}`,
    "c.md": `see ${join(homedir(), "notes")}`,
    "d.md": "write to someone@somewhere.org, not to me@example.com",
    ".env": "A=1",
    "old.sqlite": "x",
  };
  for (const [path, text] of Object.entries(files))
    await writeFile(at(path), text);
  await symlink("/etc/hostname", at("link"));
  const found = await look();
  assert.deepEqual(placesOf(found, /saved secrets/), ["a.md:2"]);
  assert.deepEqual(placesOf(found, /looks like a key/), ["b.md:3"]);
  assert.deepEqual(placesOf(found, /folder of a person/), ["c.md:1"]);
  assert.deepEqual(placesOf(found, /email/), ["d.md:1"]);
  assert.deepEqual(placesOf(found, /usually holds keys/), [".env"]);
  assert.deepEqual(placesOf(found, /database/), ["old.sqlite"]);
  assert.deepEqual(placesOf(found, /Left out/), ["link"]);
  assert.ok(!JSON.stringify(found).includes("plain-words"));
  for (const path of [...Object.keys(files), "link"]) await rm(at(path));
});

test("a package that others would not get is told of", async () => {
  await mkdir(at("node_modules/only-here"), { recursive: true });
  await writeFile(at("node_modules/only-here/index.js"), "export default 1;");
  await writeFile(
    at("node_modules/only-here/package.json"),
    '{"name":"only-here","type":"module","main":"index.js"}',
  );
  await writeFile(
    at("core/index.ts"),
    'import one from "only-here";\nexport default () => one;\n',
  );
  const words = (await look()).notes.map((note) => note.words).join("\n");
  assert.match(words, /does not work from these files alone: .*only-here/s);
  assert.ok(!words.includes(tmpdir()));
});
