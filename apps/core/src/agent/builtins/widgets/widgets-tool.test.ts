// The `widgets` tool: "show me X on Home" from the first call to the page, and what stays the person's to allow.
import assert from "node:assert/strict";
import type {
  ConversationInfo,
  Project,
  WidgetState,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let id: number;
beforeAll(async () => {
  s = await scriptedCore();
  id = (await s.request<ConversationInfo>("POST", "/api/conversations", {}))
    .body.id;
});
afterAll(() => s.close());

const PUNE = `---
export const title = "Weather in Pune";
export const icon = "cloud-sun";
export const size = [3, 3];
---
<p>{widget.data?.temp}</p>`;
const widgets = (args: object) => s.tool(id, "widgets", args as never);
const state = async () =>
  (await s.request<WidgetState>("GET", "/api/widgets")).body;
const pune = async () =>
  (await state()).own.find(({ id }) => id === "own/weather-in-pune");
const on = async (surface: string) =>
  ((await state()).surfaces[surface] ?? []).map(({ widget }) => widget);

test("a widget is made and put on Home before another, and answers go to the conversation it was made in", async () => {
  const made = await widgets({
    action: "create",
    source: PUNE,
    data: '{"temp":21}',
    before: "own/gone-quiet",
  });
  assert.equal(made.isError, false, made.text);
  assert.match(made.text, /own\/weather-in-pune .* on Home/);
  assert.deepEqual((await on("home")).slice(0, 3), [
    "own/schedules",
    "own/weather-in-pune",
    "own/gone-quiet",
  ]);
  const widget = await pune();
  assert.equal(widget?.conversation, id);
  assert.deepEqual(widget?.size, [3, 3]);
  const second = await widgets({
    action: "create",
    source: PUNE,
    on: "nowhere",
  });
  assert.match(second.text, /own\/weather-in-pune-2 .* on no page/);
  assert.equal(
    (await widgets({ action: "show", widget: "weather-in-pune-2" })).isError,
    false,
  );
  await widgets({ action: "delete", widget: "weather-in-pune-2" });
  assert.equal(
    (await state()).own.some(({ id }) => id.endsWith("-2")),
    false,
  );
});

test("an update changes only what it gives, and a command waits for the person", async () => {
  const before = await pune();
  await widgets({ action: "update", widget: "own/weather-in-pune", data: "5" });
  assert.equal((await pune())?.version, before?.version);
  const waits = await widgets({
    action: "update",
    widget: "own/weather-in-pune",
    source: PUNE.replace(
      "\n---",
      '\nexport const refresh = "echo 5";\nexport const every = 30;\n---',
    ),
  });
  assert.match(waits.text, /waits for the person to press Allow/);
  const now = await pune();
  assert.equal(now?.conversation, id);
  assert.equal(now?.refresh?.state, "off");
  const wrong = await widgets({
    action: "update",
    widget: "own/weather-in-pune",
    source: PUNE.replace("temp}", "temp"),
  });
  assert.equal(wrong.isError, true);
  assert.match(wrong.text, /Line \d/);
  assert.equal((await pune())?.version, now?.version);
});

test("any widget goes on a project's page, moves there and comes off", async () => {
  const { id: project } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Garden",
      folders: [],
    })
  ).body;
  await widgets({ action: "place", widget: "own/usage", on: "garden" });
  const placed = await widgets({
    action: "place",
    widget: "own/weather-in-pune",
    on: "Garden",
    before: "own/usage",
    height: 2,
  });
  assert.equal(
    placed.text,
    "Garden now holds, in order: own/weather-in-pune, own/usage",
  );
  await widgets({ action: "remove", widget: "own/usage", on: "Garden" });
  assert.deepEqual((await state()).surfaces[`project:${project}`], [
    { widget: "own/weather-in-pune", size: [3, 2], fixed: true },
  ]);
  const refused = async (args: object, why: RegExp) => {
    const { isError, text } = await widgets(args);
    assert.equal(isError, true);
    assert.match(text, why);
  };
  await refused({ action: "place", widget: "own/usage", on: "Attic" }, /Attic/);
  await refused({ action: "show", widget: "gone" }, /no widget "gone"/);
  await refused({ action: "place", widget: "own/usage", width: 20 }, /3 to 12/);
});

test("one of Workstation's own is changed as any other, and put back as it came", async () => {
  const widget = "own/git-activity";
  const { text: source } = await widgets({ action: "source", widget });
  assert.match(source, /const DAYS = 14;/);
  const changed = await widgets({
    action: "update",
    widget,
    source: source.replace("DAYS = 14", "DAYS = 7"),
  });
  assert.match(changed.text, /Changed from Workstation's own\./);
  const git = async () =>
    (await state()).own.find(({ id }) => id === widget)?.shipped;
  assert.deepEqual(await git(), { changed: true, newer: false });
  assert.match(
    (await widgets({ action: "source", widget })).text,
    /const DAYS = 7;/,
  );
  await widgets({ action: "delete", widget: "own/week" });
  assert.equal((await on("home")).includes("own/week"), true);
  await widgets({ action: "original", widget: "own/week" });
  await widgets({ action: "original", widget });
  assert.deepEqual(await git(), { changed: false, newer: false });
  assert.equal(
    (await state()).own.some(({ id }) => id === "own/week"),
    true,
  );
  assert.equal(
    (await widgets({ action: "original", widget: "own/weather-in-pune" }))
      .isError,
    true,
  );
});
