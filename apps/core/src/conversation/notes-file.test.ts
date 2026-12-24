import assert from "node:assert/strict";
import { test } from "node:test";
import { notesFrom, parseNotes, renderNotes } from "./notes-file.ts";

test("a notes file round-trips, with a note's later lines indented", () => {
  const texts = ["One line.", "Two lines:\nthe second."];
  const file = renderNotes("Site", texts);
  assert.match(file, /^# Notes: Site\n/);
  assert.match(file, /^- Two lines:\n {2}the second\.$/m);
  assert.deepEqual(parseNotes(file), texts);
});

test("only top-level bullets are notes", () => {
  assert.deepEqual(
    parseNotes(
      "# Notes\n\nSome prose.\n  indented prose\n\n* Starred.\n- \n- Dashed.\n",
    ),
    ["Starred.", "Dashed."],
  );
});

test("a note whose text is unchanged keeps its ID; a reworded one is new", () => {
  const have = [
    { id: "a", scope: "p", text: "Keep.", at: 1 },
    { id: "b", scope: "p", text: "Old words.", at: 2 },
  ];
  assert.equal(
    notesFrom(have, ["Keep.", "Old words."], "p", () => "x", 9),
    undefined,
  );
  assert.deepEqual(
    notesFrom(have, ["New words.", "Keep."], "p", () => "x", 9),
    [
      { id: "x", scope: "p", text: "New words.", at: 9, from: "file" },
      { id: "a", scope: "p", text: "Keep.", at: 1 },
    ],
  );
});
