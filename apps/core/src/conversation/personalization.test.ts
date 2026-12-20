import assert from "node:assert/strict";
import { test } from "node:test";
import { fromStored, instructionLayers } from "./workspace.ts";

const base = {
  coordinator: 1,
  projects: [],
  sections: [],
  conversations: [{ id: 1, title: "Athena", createdAt: 0 }],
  model: null,
  thinkingLevel: null,
};

test("personalization is a layer every conversation gets, the coordinator's too", () => {
  const state = fromStored({
    ...base,
    personalization: {
      style: "candid",
      traits: { emoji: "less", structure: "more" },
      nickname: "Raj",
      occupation: "developer",
    },
  });
  for (const conversation of [state.conversations[0], undefined]) {
    const personal = instructionLayers(state, conversation).find(
      (layer) => layer.level === "personal",
    );
    assert.match(personal?.text ?? "", /^## How to talk\nBe direct\./);
    assert.match(personal?.text ?? "", /Never use emoji\./);
    assert.match(personal?.text ?? "", /Use headers and lists/);
    assert.match(
      personal?.text ?? "",
      /## About the owner\nCall the owner Raj\./,
    );
  }
});

test("the coordinator's old tone carries over as the style", () => {
  const state = fromStored({
    ...base,
    profile: {
      name: "Athena",
      avatar: "Briar",
      color: "default",
      tone: "formal",
    },
  });
  assert.deepEqual(state.personalization, { style: "professional" });
  assert.equal(
    "tone" in state.profile,
    false,
    "the profile keeps no tone of its own",
  );
});

test("switches stored for the three earlier delegation tools carry over to agent", () => {
  const state = fromStored({
    coordinator: null,
    projects: [],
    sections: [],
    conversations: [],
    model: null,
    thinkingLevel: null,
    tools: { subagent: false, delegate: true, read: true },
  });
  assert.deepEqual(state.tools, { read: true, agent: true });
});
