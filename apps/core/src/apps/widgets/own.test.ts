// The owner's own widgets: files anything may write, a page apart, data, a command that waits for a yes, and answers.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OwnWidget, WidgetState } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { answeringTo, parseWidget } from "../../base/shared/widget-source.ts";
import { type RunningCore, startCore } from "../../core.ts";
import {
  allItems,
  client,
  EventStream,
  signIn,
  until,
} from "../../testing/helpers.ts";

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));
const own = async () =>
  (await request<WidgetState>("GET", "/api/widgets")).body.own;
const file = (name: string) => join(core.data.widgets, name);
const page = (fields: Record<string, unknown>, body = "<p>Hello</p>") =>
  `---\n${Object.entries(fields)
    .map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`)
    .join("\n")}\n---\n${body}\n`;
const open = (name: string) =>
  fetch(`${core.url}/api/widgets/${name}/page`, { headers: { cookie } });
const find = (id: string, is: (widget: OwnWidget) => boolean) =>
  until(async () => (await own()).find((item) => item.id === id && is(item)));

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-own-widgets-"));
  core = await startCore({
    scripted: true,
    home: join(base, "machine"),
    port: 0,
    picker: null,
    userHome: join(base, "home"),
    log: silentLogger,
  });
  cookie = await signIn(core.url, core.home.token);
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("a file put in the widgets folder is a widget, its data beside it reaches open pages, and its page is kept apart", async () => {
  const stream = await EventStream.open(core.url, cookie);
  await writeFile(file("disk.json"), '{"used":42}');
  await writeFile(
    file("disk.astro"),
    page({ title: "Disk: space", icon: "hard-drive", size: [6, 3] }),
  );
  const told = await stream.next("widget", ({ id }) => id === "own/disk");
  assert.deepEqual(told.data, { used: 42 });
  await writeFile(file("disk.json"), '{"used":43}');
  await stream.next(
    "widget",
    ({ data }) => (data as { used: number }).used === 43,
  );
  await stream.close();
  const widget = await find("own/disk", () => true);
  assert.equal(widget.title, "Disk: space");
  assert.deepEqual(widget.size, [6, 3]);
  const shown = await fetch(`${core.url}/api/widgets/disk/page?dark=1`, {
    headers: { cookie },
  });
  assert.match(
    shown.headers.get("content-security-policy") ?? "",
    /^sandbox allow-scripts; default-src 'none'/,
  );
  const text = await shown.text();
  assert.match(text, /color-scheme:dark/);
  assert.match(text, /Hello/);
});

test("a file that is no widget, or whose code is wrong, says why, and the others stay", async () => {
  await writeFile(file("broken.astro"), "<p>No fields</p>");
  const { problem } = await find("own/broken", () => true);
  assert.match(problem ?? "", /between two --- lines/);
  assert.equal(await (await open("broken")).text(), "");
  await writeFile(file("broken.astro"), page({ title: "x" }, "<p>{1 +}</p>"));
  await find("own/broken", (widget) => widget.problem === undefined);
  await open("broken");
  await find("own/broken", (widget) => widget.problem !== undefined);
  assert.equal(
    (await own()).some(({ id }) => id === "own/disk"),
    true,
  );
  await writeFile(file("broken.astro"), page({ title: "x" }));
  await find("own/broken", (widget) => widget.problem === undefined);
  await rm(file("broken.astro"));
});

test("what a widget is, is read from its file without running it", () => {
  const read = (code: string) => {
    const file = parseWidget(`---\n${code}\n---\n<p />`);
    return "problem" in file ? file.problem : file;
  };
  assert.deepEqual(
    read(
      "export const title = 'It\\'s on';\nexport const size = [6, 2] as const\nexport const refresh = `df | tail -1`;\nconst every = 1;",
    ),
    {
      title: "It's on",
      size: [6, 2],
      refresh: "df | tail -1",
      every: 5,
      source:
        "---\nexport const title = 'It\\'s on';\nexport const size = [6, 2] as const\nexport const refresh = `df | tail -1`;\nconst every = 1;\n---\n<p />",
    },
  );
  assert.match(String(read("export const title = name();")), /plain value/);
  assert.match(String(read("const title = 1;")), /no title/);
  assert.match(
    String(read('export const title = "x";\nexport const size = [1, 1];')),
    /"size"/,
  );
  assert.match(
    String(read('export const title = "x";\nexport const every = 0;')),
    /"every"/,
  );
  const named = answeringTo(page({ title: "x" }), 12);
  assert.equal(
    (parseWidget(named) as { conversation?: number }).conversation,
    12,
  );
  assert.equal(answeringTo(named, 13), named);
});

test("a command runs only after a yes to it as it is, and again asks when the script it names changed", async () => {
  await writeFile(file("count.sh"), "echo '{\"n\":1}'\n");
  await writeFile(
    file("count.astro"),
    page({ title: "Count", refresh: "bash ./count.sh", every: 1 }),
  );
  const stream = await EventStream.open(core.url, cookie);
  const off = await find("own/count", () => true);
  assert.equal(off.refresh?.state, "off");
  const allow = (hash = "") =>
    request("PUT", "/api/widgets/count/refresh", { on: true, hash });
  assert.equal((await allow("another")).status, 409);
  assert.equal((await allow(off.refresh?.hash)).status, 200);
  const told = await stream.next("widget", ({ id }) => id === "own/count");
  assert.deepEqual(told.data, { n: 1 });
  await stream.close();
  await writeFile(file("count.sh"), "echo no >&2; exit 3\n");
  const changed = await find(
    "own/count",
    ({ refresh }) => refresh?.state === "changed",
  );
  await allow(changed.refresh?.hash);
  const failed = await find(
    "own/count",
    ({ problem }) => problem !== undefined,
  );
  assert.equal(failed.problem, "Its command failed: It ended with code 3: no");
  assert.match(await readFile(core.home.widgets, "utf8"), /"count"/);
});

test("what the person does in it goes to the conversation it names, as information and not as their word", async () => {
  assert.equal(
    (await request("POST", "/api/widgets/disk/answer", { value: 1 })).status,
    409,
  );
  const { id } = (
    await request<{ id: number }>("POST", "/api/conversations", {})
  ).body;
  await writeFile(
    file("todo.astro"),
    page({ title: "To do", conversation: id }),
  );
  await find("own/todo", ({ conversation }) => conversation === id);
  const sent = await request("POST", "/api/widgets/todo/answer", {
    value: { done: ["milk"] },
  });
  assert.equal(sent.status, 200);
  await until(async () =>
    (await allItems(core.url, cookie, 10, id)).find(
      (item) =>
        item.kind === "user" &&
        item.text.text.includes('{"done":["milk"]}') &&
        item.from?.trust === "system" &&
        item.from.source.id === "own/todo",
    ),
  );
});

test("deleting one takes its files", async () => {
  assert.equal((await request("DELETE", "/api/widgets/disk")).status, 200);
  assert.equal((await request("DELETE", "/api/widgets/disk")).status, 404);
  await assert.rejects(readFile(file("disk.json")));
});
