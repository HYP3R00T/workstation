import assert from "node:assert/strict";
import { test } from "node:test";
import { PROFILES, renderProfile, replaceProfiles } from "./profiles.ts";

test("a line under {if name} is kept only when that is set, indented or not", () => {
  const body =
    "Always.\n{if a}- Only with a.\n  {if b}- Only with b.\n{name} ends.";
  assert.equal(
    renderProfile({ body }, { a: "on", name: "It" }),
    "Always.\n- Only with a.\nIt ends.",
  );
  assert.equal(
    renderProfile({ body }, { b: "on" }),
    "Always.\n- Only with b.\n{name} ends.",
  );
});

test("the coordinator's review and checkout rules appear only when the project has them on", () => {
  const off = renderProfile(PROFILES.coordinator, { "project.name": "Site" });
  assert.doesNotMatch(off, /\{if /);
  assert.doesNotMatch(off, /Review is on/);
  const on = renderProfile(PROFILES.coordinator, {
    "project.name": "Site",
    "project.review": "on",
  });
  assert.match(on, /^- Review is on for this project/m);
});

test("the owner's file with a built-in profile's name replaces it, and only then", () => {
  // A worker starts without ask_human, but nothing locks it out.
  assert.ok(PROFILES.worker.off?.includes("ask_human"));
  replaceProfiles([
    { name: "worker", description: "Mine.", instructions: "Do it my way." },
    { name: "reviewer", description: "Not a profile.", instructions: "x" },
  ]);
  try {
    assert.equal(PROFILES.worker.body, "Do it my way.");
    assert.equal(PROFILES.worker.off === undefined, true);
    assert.match(PROFILES.athena.body, /\{name\}/);
  } finally {
    replaceProfiles([]);
  }
  assert.ok(PROFILES.worker.off?.includes("ask_human"));
});

test("a line under {if !name} is kept only when that is not set", () => {
  const body = "{if !a}- Without a.\n{if a}- With a.";
  assert.equal(renderProfile({ body }, {}), "- Without a.");
  assert.equal(renderProfile({ body }, { a: "on" }), "- With a.");
});
