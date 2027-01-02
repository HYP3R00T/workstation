// The skills that ship with Workstation can all be used, and the prompt's list shows their descriptions whole.
import assert from "node:assert/strict";
import { test } from "vitest";
import { baseFor } from "../../conversation/instructions/instruction-text.ts";
import { CLAUDE_PROGRAM } from "../../models/claude-code/as-program.ts";
import { PI } from "../../models/programs/pi.ts";
import { listingLine } from "./scan.ts";
import { SkillService } from "./service.ts";

test("every built-in skill is usable, and its line in the prompt is not cut", async () => {
  const service = new SkillService({
    userHome: "/nowhere",
    workstationHome: "/nowhere",
  });
  const { skills } = await service.scan(undefined, { added: [] });
  // The base of every prompt names these.
  for (const name of ["artifact", "build-studio", "workstation"])
    assert.ok(
      [PI, CLAUDE_PROGRAM].every((program) =>
        baseFor(program).includes(`skill \`${name}\``),
      ) && skills.some((skill) => skill.name === name),
      name,
    );
  for (const skill of skills) {
    assert.equal(skill.status, "ok", skill.name);
    if (skill.modelInvocable)
      assert.ok(!listingLine(skill).includes("…"), skill.name);
  }
});
