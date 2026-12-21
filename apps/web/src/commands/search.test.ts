import assert from "node:assert/strict";
import { test } from "node:test";
import {
  highlightRuns,
  matchCommand,
  relatedWords,
  searchCommands,
  stem,
} from "./search.ts";

const commands = [
  { id: "theme.select", title: "Select theme", category: "Appearance" },
  {
    id: "theme.toggleMode",
    title: "Switch between light and dark",
    category: "Appearance",
  },
  {
    id: "account.signOut",
    title: "Sign out of this browser",
    category: "Account",
  },
  { id: "view.togglePanel", title: "Show or hide the panel", category: "View" },
  {
    id: "preferences.openKeyboard",
    title: "Open keyboard shortcuts",
    category: "Preferences",
    keywords: "hotkeys",
  },
];
const titles = (query: string) =>
  searchCommands(query, commands).map((r) => r.command.title);

test("plural and singular meet", () => {
  assert.equal(stem("themes"), "theme");
  assert.equal(stem("batches"), "batch");
  assert.equal(stem("class"), "class");
});

test("related words come from groups, not the word itself", () => {
  assert.ok(relatedWords("themes").includes("dark"));
  assert.ok(!relatedWords("themes").includes("theme"));
});

test("a direct hit outranks a related one, and related ones are still found", () => {
  const found = titles("themes");
  assert.equal(found[0], "Select theme");
  assert.ok(found.includes("Switch between light and dark"));
});

test("every word of the query must match", () => {
  assert.deepEqual(titles("theme banana"), []);
  assert.deepEqual(titles("sign browser"), ["Sign out of this browser"]);
});

test("keywords find a command", () => {
  assert.deepEqual(titles("hotkeys"), ["Open keyboard shortcuts"]);
});

test("letters in order find a command, and start-of-word hits rank first", () => {
  assert.equal(titles("kybd")[0], "Open keyboard shortcuts");
  assert.equal(titles("shrt")[0], "Open keyboard shortcuts");
  assert.equal(titles("sel")[0], "Select theme");
});

test("an empty query keeps everything in order", () => {
  assert.equal(searchCommands("", commands).length, commands.length);
});

test("matched characters are reported for highlighting", () => {
  const match = matchCommand("the", commands[0] as (typeof commands)[number]);
  assert.deepEqual(match?.indexes, [7, 8, 9]);
  assert.deepEqual(highlightRuns("Select theme", [7, 8, 9]), [
    ["Select ", false],
    ["the", true],
    ["me", false],
  ]);
});
