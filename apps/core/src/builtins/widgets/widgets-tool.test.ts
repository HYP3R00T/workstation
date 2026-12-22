// The `widgets` tool: "show me X on Home" from the first call to the page, and what stays the person's to allow.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type {
  ConversationInfo,
  Project,
  WidgetState,
} from "@workstation/protocol";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

let s: ScriptedCore;
let id: number;
before(async () => {
  s = await scriptedCore();
  id = (await s.request<ConversationInfo>("POST", "/api/conversations", {}))
    .body.id;
});
after(() => s.close());

const widgets = (args: object) => s.tool(id, "widgets", args as never);
const state = async () =>
  (await s.request<WidgetState>("GET", "/api/widgets")).body;
const on = async (surface: string) =>
  ((await state()).surfaces[surface] ?? []).map(({ widget }) => widget);

test("a widget is made and put on Home before another, and answers go to the conversation it was made in", async () => {
  const made = await widgets({
    action: "create",
    title: "Weather in Pune",
    icon: "cloud-sun",
    html: "<p id=now></p><script>widget.onData((d)=>{now.textContent=d.temp})</script>",
    data: '{"temp":21}',
    width: 3,
    before: "app/usage",
  });
  assert.equal(made.isError, false, made.text);
  assert.match(made.text, /own\/weather-in-pune .* on Home/);
  assert.deepEqual((await on("home")).slice(0, 3), [
    "app/working",
    "own/weather-in-pune",
    "app/usage",
  ]);
  const [widget] = (await state()).own;
  assert.equal(widget?.conversation, id);
  assert.deepEqual(widget?.size, [3, 3]);
  const second = await widgets({
    action: "create",
    title: "Weather in Pune",
    html: "<p>x</p>",
    on: "nowhere",
  });
  assert.match(second.text, /own\/weather-in-pune-2 .* on no page/);
  assert.equal(
    (await widgets({ action: "show", widget: "weather-in-pune-2" })).isError,
    false,
  );
  await widgets({ action: "delete", widget: "weather-in-pune-2" });
  assert.equal((await state()).own.length, 1);
});

test("an update changes only what it gives, and a command waits for the person", async () => {
  const before = (await state()).own[0];
  await widgets({ action: "update", widget: "own/weather-in-pune", data: "5" });
  assert.equal((await state()).own[0]?.version, before?.version);
  const waits = await widgets({
    action: "update",
    widget: "own/weather-in-pune",
    refresh: "echo 5",
    every: 30,
  });
  assert.match(waits.text, /waits for the person to press Allow/);
  const now = (await state()).own[0];
  assert.equal(now?.title, "Weather in Pune");
  assert.equal(now?.refresh?.state, "off");
});

test("any widget goes on a project's page, moves there and comes off; another's cannot be changed", async () => {
  const { id: project } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Garden",
      folders: [],
    })
  ).body;
  await widgets({ action: "place", widget: "app/usage", on: "garden" });
  const placed = await widgets({
    action: "place",
    widget: "own/weather-in-pune",
    on: "Garden",
    before: "app/usage",
    height: 2,
  });
  assert.equal(
    placed.text,
    "Garden now holds, in order: own/weather-in-pune, app/usage",
  );
  await widgets({ action: "remove", widget: "app/usage", on: "Garden" });
  assert.deepEqual((await state()).surfaces[`project:${project}`], [
    { widget: "own/weather-in-pune", size: [3, 2] },
  ]);
  const refused = async (args: object, why: RegExp) => {
    const { isError, text } = await widgets(args);
    assert.equal(isError, true);
    assert.match(text, why);
  };
  await refused(
    { action: "update", widget: "app/usage", html: "x" },
    /Workstation's own/,
  );
  await refused({ action: "place", widget: "app/usage", on: "Attic" }, /Attic/);
  await refused({ action: "show", widget: "gone" }, /no widget "gone"/);
  await refused({ action: "place", widget: "app/usage", width: 20 }, /3 to 12/);
});
