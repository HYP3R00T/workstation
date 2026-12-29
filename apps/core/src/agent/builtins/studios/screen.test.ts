// The `studio_screen` tool with a real headless browser and a small page in place of the web app. Skipped where neither
// Chromium nor Chrome is installed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { NoBrowser, withPage } from "../../../computer/machine/chromium.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import { allItems, client, signIn, until } from "../../../testing/helpers.ts";

const skip = await withPage(
  { width: 100, height: 100, timeoutMs: 20_000 },
  async () => false,
).catch((error: unknown) => {
  if (error instanceof NoBrowser) return true;
  throw error;
});

const PAGE = `<!doctype html><title>App</title><body><div id="root">
<button aria-label="Outside">The app's</button><main></main></div><script src="/app.js"></script>`;
/** Shows the studio its address names once Core has said it is on, as only someone signed in is told. */
const APP = `
(async () => {
const [, , id, screen] = location.hash.split('/');
const { studios } = await fetch('/api/studios').then((reply) => reply.json());
const main = document.querySelector('main');
if (studios.find((item) => item.id === id)?.enabled && screen !== 'nope') {
  main.innerHTML = '<div data-studio-screen><input placeholder="Title"><button>Save</button><p></p></div>';
  main.querySelector('button').onclick = () => {
    main.querySelector('p').textContent = 'Saved ' + main.querySelector('input').value;
    console.error('saving went wrong');
  };
  if (screen !== 'framed') return;
  // As the app shows it: in a frame that has an origin of its own.
  const frame = document.createElement('iframe');
  frame.name = 'studio-screen';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.cssText = 'margin-top: 80px; visibility: hidden';
  frame.onload = () => { frame.style.visibility = 'visible'; };
  frame.src = '/studio-frame.html';
  main.querySelector('[data-studio-screen]').replaceChildren(frame);
} else main.innerHTML = '<div data-studio-missing>Choose a screen</div>';
})();
`;
const FRAMED = `<!doctype html><body><p>empty</p><input placeholder="Title"><button>Fill</button>
<script src="/framed.js"></script>`;
const FRAMED_SCRIPT = `
document.querySelector('button').onclick = () => {
  document.querySelector('p').textContent = 'filled inside ' + self.origin + ' with ' + document.querySelector('input').value;
  console.error('and complained');
  // Its second half comes later than the look waits after a step.
  setTimeout(() => document.body.append('later'), 300);
};
`;

let base: string;
let core: RunningCore;
let cookie: string;
let chat: number;
let calls = 0;
const request = client(() => ({ url: core.url, cookie }));

const call = async (tool: string, args: Record<string, unknown>) => {
  await request("POST", `/api/conversations/${chat}/messages`, {
    clientId: randomUUID(),
    text: `call the tool ${tool} ${JSON.stringify(args)}`,
  });
  const nth = calls++;
  return until(
    async () =>
      (await allItems(core.url, cookie, 100, chat)).flatMap((item) =>
        item.kind === "toolResult" ? [item] : [],
      )[nth],
    60_000,
  );
};

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-studio-screen-"));
  const web = join(base, "web");
  await mkdir(web);
  await writeFile(
    join(web, "index.html"),
    PAGE.replace("<script", '<script type="module"'),
  );
  await writeFile(join(web, "app.js"), APP);
  await writeFile(join(web, "studio-frame.html"), FRAMED);
  await writeFile(join(web, "framed.js"), FRAMED_SCRIPT);
  core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    stubTokensPerSecond: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
    webDist: web,
    studios: { watch: false },
  });
  cookie = await signIn(core.url, core.home.token);
  chat = (await request<ConversationInfo>("POST", "/api/conversations", {}))
    .body.id;
  await call("studios", { action: "create", name: "Notes" });
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("an agent tries a screen and gets a picture, its words and its errors", {
  skip,
}, async () => {
  const seen = await call("studio_screen", {
    id: "notes",
    steps: [{ fill: "Title", text: "One" }, { click: "save" }],
  });
  assert.equal(seen.isError, false, seen.output.text);
  assert.match(seen.output.text, /Saved One/);
  assert.match(seen.output.text, /logged an error:\nsaving went wrong/);
  assert.match(seen.output.text, /save: first change after \d+ ms/);
  assert.equal(seen.images, 1);
  const sessions = (
    await request<{ sessions: unknown[] }>("GET", "/api/sessions")
  ).body.sessions;
  assert.equal(sessions.length, 1, "the browser's session has ended");
});

test("a screen in a frame of its own is tried in the same way", {
  skip,
}, async () => {
  const seen = await call("studio_screen", {
    id: "notes",
    screen: "framed",
    steps: [{ fill: "Title", text: "One" }, { click: "Fill" }],
  });
  assert.equal(seen.isError, false, seen.output.text);
  assert.match(seen.output.text, /filled inside null with One/);
  assert.match(seen.output.text, /and complained/);
  assert.match(
    seen.output.text,
    /Fill: first change after \d+ ms, last after [34]\d\d ms/,
  );
});

test("a control that is not the studio's, and a screen that is not there, are said to be missing", {
  skip,
}, async () => {
  const outside = await call("studio_screen", {
    id: "notes",
    steps: [{ click: "Outside" }],
  });
  assert.equal(outside.isError, true);
  assert.match(
    outside.output.text,
    /no control "Outside"\. There are: Title, Save/,
  );
  const missing = await call("studio_screen", { id: "notes", screen: "nope" });
  assert.equal(missing.isError, true);
  assert.match(missing.output.text, /did not open/);
});

test("a studio that is off is not opened", async () => {
  await call("studios", { action: "off", id: "notes" });
  const off = await call("studio_screen", { id: "notes" });
  assert.match(off.output.text, /Notes is off/);
});

test("without a browser it says so", async () => {
  const path = process.env.PATH;
  await call("studios", { action: "on", id: "notes" });
  process.env.PATH = base;
  try {
    const none = await call("studio_screen", { id: "notes" });
    assert.match(none.output.text, /Neither Chromium nor Chrome is installed/);
  } finally {
    process.env.PATH = path;
  }
});

test("work that takes too long is ended with its browser", {
  skip,
}, async () => {
  await assert.rejects(
    withPage({ width: 100, height: 100, timeoutMs: 1_500 }, async (page) => {
      await page.run("new Promise(() => {})");
    }),
    /longer than 1\.5 seconds/,
  );
});
