// The skills that ship with Workstation can all be used, and the prompt's list shows their descriptions whole.
import assert from "node:assert/strict";
import { test } from "node:test";
import { listingLine } from "./scan.ts";
import { SkillService } from "./service.ts";

test("every built-in skill is usable, and its line in the prompt is not cut", async () => {
  const service = new SkillService({
    userHome: "/nowhere",
    workstationHome: "/nowhere",
  });
  const { skills } = await service.scan(undefined, { added: [] });
  assert.ok(skills.some((skill) => skill.name === "build-studio"));
  for (const skill of skills) {
    assert.equal(skill.status, "ok", skill.name);
    if (skill.modelInvocable)
      assert.ok(!listingLine(skill).includes("…"), skill.name);
  }
});
