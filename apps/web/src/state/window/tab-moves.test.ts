import assert from "node:assert/strict";
import { test } from "vitest";
import {
  began,
  change,
  closeLeft,
  closeTab,
  drop,
  EMPTY,
  keyOf,
  leftOf,
  listShows,
  moveTab,
  newTab,
  openPage,
  openSpace,
  put,
  type Space,
  showStudio,
  showTalk,
  stepTab,
  swap,
  type Tabs,
  tabOf,
  talkInUse,
  tidy,
} from "./tab-moves.ts";

const home: Tabs = { tabs: [{ id: "t1", page: "home" }], on: "t1", spaces: {} };
const names = ({ tabs }: Tabs) =>
  tabs.map((tab) => ("space" in tab ? tab.space : tab.page));
const inView = (state: Tabs) => {
  const tab = tabOf(state);
  return "space" in tab ? tab.space : tab.page;
};
const talk = (of: number) => ({ type: "conversation" as const, of });
const led: Space = { ...EMPTY, lead: 1 };

test("a click turns the tab in view into the project, and what was open in the old one stays", () => {
  const a = change(openSpace(home, "a"), "a", (space) =>
    put({ ...space, lead: 1 }, talk(5)),
  );
  const b = openSpace(a, "b");
  assert.deepEqual(names(b), ["b"]);
  const back = openSpace(b, "a");
  assert.deepEqual(names(back), ["a"]);
  assert.equal(back.spaces.a?.on, "conversation:5");
});

test("a project opens behind the tab in view when asked, and is never open twice", () => {
  const two = openSpace(openSpace(home, "a"), "b", true);
  assert.deepEqual(names(two), ["a", "b"]);
  assert.equal(inView(two), "a");
  assert.equal(openSpace(two, "b", true), two);
  const there = openSpace(two, "b");
  assert.deepEqual(names(there), ["a", "b"]);
  assert.equal(inView(there), "b");
});

test("a new tab always comes at the end, on Home and in view, also when Home is open", () => {
  const two = newTab(home);
  assert.deepEqual(names(two), ["home", "home"]);
  assert.equal(two.on, two.tabs[1]?.id);
  const three = newTab({ ...two, on: "t1" });
  assert.equal(three.on, three.tabs[2]?.id);
  assert.equal(new Set(three.tabs.map(({ id }) => id)).size, 3);
  assert.deepEqual(names(newTab(openPage(home, "studios"))), [
    "studios",
    "home",
  ]);
  // Closed, it goes back to where it was opened.
  assert.equal(closeTab(three, three.on).on, "t1");
});

test("a project chosen in a new tab turns it into that project, or goes to the tab it has", () => {
  const a = newTab(openSpace(home, "a"));
  assert.deepEqual(names(openSpace(a, "b")), ["a", "b"]);
  const there = openSpace(a, "a");
  assert.deepEqual(names(there), ["a"]);
  assert.equal(inView(there), "a");
});

test("a page opens in the page tab in view, and from a project in the one that shows it", () => {
  const two = newTab(home);
  const studios = openPage(two, "studios");
  assert.deepEqual(names(studios), ["home", "studios"]);
  const a = newTab(openSpace(studios, "a"));
  assert.deepEqual(names(openPage(a, "activity")), ["home", "a", "activity"]);
  const from = { ...openPage(a, "activity"), on: studios.on };
  assert.equal(openPage(from, "activity").on, a.on);
});

test("a page goes to the page tab there is, which goes when it led to a project that has its own", () => {
  const a = openSpace(home, "a");
  const paged = openPage(a, "home");
  assert.deepEqual(names(paged), ["a", "home"]);
  assert.deepEqual(names(openPage(paged, "studios")), ["a", "studios"]);
  const back = openSpace(paged, "a");
  assert.deepEqual(names(back), ["a"]);
  assert.equal(inView(back), "a");
});

test("closing a page returns to where it was opened, and the last tab closed leaves Home", () => {
  let state = openSpace(home, "a");
  state = openSpace(state, "b", true);
  state = openPage(state, "preferences");
  assert.equal(inView(closeTab(state, state.on)), "a");
  assert.deepEqual(names(closeTab(openSpace(home, "a"), "t1")), ["home"]);
});

test("tabs move and step round", () => {
  let state = openSpace(home, "a");
  state = openSpace(state, "b", true);
  state = openPage(state, "home");
  const last = state.tabs[2]?.id ?? "";
  assert.deepEqual(names(moveTab(state, last, 0)), ["home", "a", "b"]);
  assert.equal(inView(stepTab(state, 1)), "a");
  assert.equal(inView(stepTab(state, -1)), "b");
});

test("a conversation opens beside the Lead, and the Lead goes left again", () => {
  const beside = showTalk(led, talk(5));
  assert.deepEqual(leftOf(beside), talk(1));
  assert.equal(beside.on, "conversation:5");
  assert.equal(beside.right, true);
  const swapped = swap(beside);
  assert.deepEqual(leftOf(swapped), talk(5));
  assert.equal(swapped.on, "conversation:1");
  assert.deepEqual(leftOf(swap(swapped)), talk(1));
  assert.deepEqual(swap(swapped).items, beside.items);
  const alone = closeLeft(beside);
  assert.deepEqual(leftOf(alone), talk(5));
  assert.deepEqual(alone.items, []);
  const again = showTalk(alone, talk(1));
  assert.deepEqual(leftOf(again), talk(1));
  assert.deepEqual(again.items, [talk(5)]);
});

test("beside a studio a conversation takes the place of the chat", () => {
  const studio = showStudio(led, "career");
  assert.equal(listShows(studio), false);
  const there = showTalk(studio, talk(5));
  assert.deepEqual(leftOf(there), talk(5));
  assert.equal(there.right, false);
  const files = put(there, { type: "files", of: 5 });
  assert.equal(files.right, true);
  const alone = closeLeft(files);
  assert.equal(alone.chat, false);
  assert.deepEqual(leftOf(alone), talk(5));
});

test("closing an item shows the one beside it, then the overview, or the chat beside a studio", () => {
  const files = { type: "files" as const, of: 1 };
  let space = put(put(led, talk(5)), files);
  space = drop(space, keyOf(files));
  assert.equal(space.on, "conversation:5");
  space = drop(space, "conversation:5");
  assert.equal(space.on, undefined);
  assert.equal(space.right, true);
  const beside = put(showStudio(led, "career"), files);
  assert.equal(beside.right, true);
  assert.equal(drop(beside, keyOf(files)).right, false);
});

test("a new conversation that began keeps its place", () => {
  assert.equal(began(put(led, { type: "new" }), 9).on, "conversation:9");
  assert.deepEqual(
    leftOf(began({ ...led, left: { type: "new" } }, 9)),
    talk(9),
  );
});

test("what is gone leaves the tabs", () => {
  let state = change(openSpace(home, "a"), "a", () =>
    put(put(led, talk(5)), { type: "files", of: 6 }),
  );
  state = openSpace(state, "b", true);
  state = change(state, "b", () => led);
  const left = tidy(state, {
    lead: (key) => (key === "b" ? false : 2),
    conversation: (id) => id === 5,
    section: () => true,
  });
  assert.deepEqual(names(left), ["a"]);
  assert.deepEqual(left.spaces.a?.items, [talk(5)]);
  assert.equal(left.spaces.a?.lead, 2);
  assert.equal(left.spaces.b, undefined);
});

test("the conversation in use is the side last used, or the one that covers the other", () => {
  const two = put(led, talk(5));
  assert.deepEqual(talkInUse(two, false, "left"), leftOf(led));
  assert.deepEqual(talkInUse(two, false, "right"), talk(5));
  assert.deepEqual(talkInUse(two, true, "left"), talk(5));
  assert.deepEqual(
    talkInUse({ ...two, right: false }, true, "right"),
    leftOf(led),
  );
  // Files beside a conversation belong to it.
  assert.deepEqual(
    talkInUse(put(led, { type: "files", of: 1 }), true, "right"),
    leftOf(led),
  );
});
