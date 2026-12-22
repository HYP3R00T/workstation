import assert from "node:assert/strict";
import { test } from "node:test";
import { instructionLayers } from "./instruction-layers.ts";
import { fromStored } from "./workspace.ts";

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
