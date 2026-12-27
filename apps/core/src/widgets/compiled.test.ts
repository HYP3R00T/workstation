// Widgets compiled and drawn: Workstation's own with what Core would answer, and what a widget may not have.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "vitest";
import { CompiledWidgets } from "./compiled.ts";
import { widgetPage } from "./page.ts";

const at = Date.now() - 120_000;
/** What each path answers, as far as the widgets look at it. */
const KNOWN: Readonly<Record<string, unknown>> = {
  "/api/workspace": {
    projects: [
      {
        id: "p1",
        name: "Garden <b>&</b> shed",
        icon: "rocket",
        color: "green",
      },
      { id: "p2", name: "Attic", icon: "folder", color: "default" },
    ],
    sections: [
      { id: "s1", projectId: "p1" },
      { id: "s2", projectId: "p2" },
    ],
    conversations: [
      {
        id: 1,
        title: "Plant",
        sectionId: "s1",
        busy: true,
        busySince: at,
        updatedAt: at,
      },
      { id: 2, title: "Dig", sectionId: "s1", busy: false, updatedAt: at },
      { id: 3, title: "Sort", sectionId: "s2", busy: false, updatedAt: at },
    ],
  },
  "/api/agenda?days=7": {
    items: [
      {
        at: Date.now(),
        title: "Water",
        state: "attention",
        projectId: "p1",
        open: "#/schedules",
      },
      { at: Date.now(), title: "Weed", state: "done", open: "#/schedules" },
    ],
  },
  "/api/activity?count=1000": {
    events: [
      { kind: "answer", conversationId: 1, at, ms: 90_000 },
      { kind: "answer", conversationId: 3, at, ms: 30_000 },
      { kind: "answer", conversationId: 3, at: 1, ms: 900_000 },
    ],
  },
  "/api/activity?count=200": {
    events: [
      {
        kind: "answer",
        conversationId: 2,
        at,
        outcome: "answered",
        text: "Dug",
      },
    ],
  },
  "/api/studios": {
    studios: [{ id: "a", name: "Books", enabled: true, parts: ["screens"] }],
  },
  "/api/usage/days?count=14": {
    days: [
      { date: "2026-01-01" },
      {
        date: "2026-01-02",
        tokens: 1200,
        models: { "claude-code/sonnet": { totalTokens: 1200 } },
      },
    ],
  },
  "/api/usage/subscriptions": {
    subscriptions: [
      { name: "Plan", windows: [{ hours: 5, usedPercent: 25, resetsAt: at }] },
    ],
  },
  "/api/git/activity?days=14": {
    repositories: 1,
    commits: 3,
    additions: 10,
    deletions: 2,
    days: [
      { date: "2026-01-01", commits: 0 },
      { date: "2026-01-02", commits: 3 },
    ],
    projects: [],
  },
  "/api/github/issues": {
    items: [{ title: "Leak", url: "https://a.b/1", number: 1, updatedAt: at }],
  },
  "/api/github/pulls": { items: [], problem: "Not signed in." },
};
const SHOWS: Readonly<Record<string, RegExp>> = {
  "git-activity": /\+10[\s\S]*height: 100%/,
  "gone-quiet": /Every project was used/,
  issues: /data-open="https:\/\/a\.b\/1"[\s\S]*Leak[\s\S]*#1 · 2 min/,
  projects:
    /--project-green[\s\S]*<svg id="rocket"[\s\S]*Garden &lt;b&gt;&amp;&lt;\/b&gt; shed[\s\S]*1 running[\s\S]*Attic[\s\S]*2 min/,
  "pull-requests": /Not signed in\./,
  results: /#\/c\/2[\s\S]*Dig[\s\S]*Dug/,
  schedules: /has ask[\s\S]*Water[\s\S]*Today[\s\S]*Weed[\s\S]*Done/,
  studios: /#\/studios\/a[\s\S]*Books/,
  usage:
    /1\.2K[\s\S]*not counted yet[\s\S]*sonnet: 1\.2K[\s\S]*height: 100%[\s\S]*25% used[\s\S]*value="25"/,
  week: /Garden[\s\S]*75%[\s\S]*Attic[\s\S]*25%/,
  working: /#\/c\/1[\s\S]*Plant[\s\S]*· 2 min/,
};

const compiled = new CompiledWidgets();
/** The HTML a component draws, as its page would. */
const drawn = async (code: string, widget: object) => {
  let render: (() => Promise<string>) | undefined;
  new Function("startWidget", "widget", code)((it: typeof render) => {
    render = it;
  }, widget);
  return (await render?.()) ?? "";
};

test("Workstation's own widgets draw what they read", async () => {
  const folder = join(import.meta.dirname, "shipped");
  const files = await readdir(folder);
  assert.deepEqual(
    files.map((file) => file.replace(".astro", "")).sort(),
    Object.keys(SHOWS).sort(),
  );
  await Promise.all(
    files.map(async (file) => {
      const name = file.replace(".astro", "");
      const source = await readFile(join(folder, file), "utf8");
      const { code } = await compiled.of(name, source);
      const html = await drawn(code, {
        read: async (path: string) => structuredClone(KNOWN[path]),
        ago: () => "2 min",
        icon: async (name: string) => `<svg id="${name}"></svg>`,
        idle: () => {},
      });
      assert.match(html, SHOWS[name] ?? /^$/, name);
    }),
  );
});

test("its styles are its own, and its page stays one script whatever is in the file", async () => {
  const made = await compiled.of(
    "one",
    '---\nexport const title = "x";\n---\n<p>{"</script><!--"}</p>\n<style>p { color: red }</style>\n<script>const n: number = 1; widget.answer(n);</script>',
  );
  assert.match(made.css, /p[^{]*astro[^{]*\{/);
  const page = widgetPage(made, true);
  assert.equal(page.match(/<\/script/g)?.length, 2);
  assert.match(await drawn(made.code, {}), /&lt;\/script&gt;/);
});

test("what cannot work in a card is refused in plain words, and one mistake leaves the others alone", async () => {
  const of = (name: string, front: string, body: string) =>
    compiled.of(name, `---\n${front}\n---\n${body}`);
  const [, ...wrong] = await Promise.allSettled([
    of("fine", "", "<p>Fine</p>"),
    of("imports", 'import x from "node:fs";', "<p>{x}</p>"),
    of("inline", "", "<script is:inline>1</script>"),
    of("code", "const = 1;", "<p />"),
  ]);
  const said = wrong.map((it) =>
    it.status === "rejected" ? (it.reason as Error).message : "",
  );
  assert.match(said[0] ?? "", /imports nothing, and this one has "node:fs"/);
  assert.match(said[1] ?? "", /has no attributes/);
  assert.match(said[2] ?? "", /^Line 2: /);
  await of("fine", "", "<p>Fine</p>");
});
