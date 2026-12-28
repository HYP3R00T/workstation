// The live prompt preview: what the coordinator or a Lead would be sent, part by part, built by the same functions as a
// real turn, with unsaved changes applied to the preview only.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationSetup,
  Project,
  PromptPreview,
} from "@workstation/protocol";
import { test } from "vitest";
import { scriptedCore } from "../../testing/scripted-core.ts";

const INSTRUCTION_LEVELS = new Set([
  "workstation",
  "personal",
  "profile",
  "coordinator",
  "place",
  "project",
  "section",
  "conversation",
  "state",
  "secrets",
]);

test("the preview is what a turn gets, part by part, and a draft changes only the preview", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const athena = (await s.workspace()).coordinator;
    await s.request("PATCH", "/api/coordinator", { instructions: "Be brief." });
    const preview = async (body: unknown) => {
      const response = await s.request<PromptPreview>(
        "POST",
        "/api/prompt-preview",
        body,
      );
      assert.equal(response.status, 200);
      return response.body;
    };
    const now = await preview({ target: "coordinator" });
    const setup = (
      await s.request<ConversationSetup>(
        "GET",
        `/api/conversations/${athena}/setup`,
      )
    ).body;
    // The instruction parts, joined, are exactly the instructions the conversation runs with.
    assert.equal(
      now.segments
        .filter((item) => INSTRUCTION_LEVELS.has(item.level))
        .map((item) => item.text)
        .join("\n\n"),
      setup.instructions,
    );
    const persona = now.segments.find((item) => item.level === "coordinator");
    assert.match(persona?.path ?? "", /coordinator\/persona\.md$/);
    assert.match(persona?.text ?? "", /Be brief\./);
    const profile = now.segments.find((item) => item.level === "profile");
    assert.match(profile?.path ?? "", /coordinator\/operating\.md$/);
    assert.match(now.message, /^<message from="owner"/);
    assert.ok(now.tokens > 0);

    // A draft: new words, a changed operating text and a tool off. Saved nothing.
    const draft = await preview({
      target: "coordinator",
      draft: {
        instructions: "Be thorough.",
        operating: "---\nname: athena\n---\nYou are {name}, drafted.",
        tools: { bash: false },
      },
    });
    assert.match(
      draft.segments.find((item) => item.level === "coordinator")?.text ?? "",
      /Be thorough\./,
    );
    assert.match(
      draft.segments.find((item) => item.level === "profile")?.text ?? "",
      /drafted\./,
    );
    const bash = draft.tools.find((item) => item.name === "bash");
    assert.equal(bash?.enabled, false);
    assert.equal(bash?.source, "conversation");
    assert.match(
      draft.segments.find((item) => item.level === "tools_off")?.text ?? "",
      /bash/,
    );
    assert.equal((await s.workspace()).profile.instructions, "Be brief.");
    const again = await preview({ target: "coordinator" });
    assert.doesNotMatch(
      again.segments.find((item) => item.level === "profile")?.text ?? "",
      /drafted\./,
    );

    // A Lead that has not been opened yet, with its lead.md drafted after its profile.
    await mkdir(join(s.base, "site"));
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [join(s.base, "site")],
      })
    ).body;
    const lead = await preview({
      target: { lead: project.id },
      draft: { lead: "Ship small changes." },
    });
    const levels = lead.segments.map((item) => item.label);
    assert.equal(
      levels.indexOf("Lead (lead.md)"),
      levels.indexOf("Profile: coordinator") + 1,
    );
    assert.match(
      lead.segments.find((item) => item.level === "place")?.text ?? "",
      /project "Site"/,
    );
    // A new project shows in the coordinator's State, worked out live.
    const state = (await preview({ target: "coordinator" })).segments.findLast(
      (item) => item.level === "state",
    );
    assert.equal(state?.level, "state");
    assert.equal(state?.source, "live");
    assert.match(state?.text ?? "", /Site/);
  } finally {
    await s.close();
  }
});
