// The base of every prompt: the same rules for both programs, and the general habits and pi's own tools only where the
// program does not bring them.
import assert from "node:assert/strict";
import { test } from "vitest";
import { CLAUDE_PROGRAM } from "../../models/claude-code/as-program.ts";
import { PI } from "../../models/programs/pi.ts";
import { baseFor, MESSAGES_RULE } from "./instruction-text.ts";

test("each program is told what it does not know, and nothing of tools it has not", () => {
  const pi = baseFor(PI);
  const claude = baseFor(CLAUDE_PROGRAM);
  for (const base of [pi, claude]) {
    assert.ok(base.endsWith(MESSAGES_RULE));
    assert.match(base, /Look at the thing itself/);
    assert.match(base, /project's own folder: look there first/);
    assert.match(base, /a hook\. It stops only what it must/);
    assert.match(base, /`decide`/);
    // What needs no model comes before what does.
    assert.match(
      base,
      /a hook\.[\s\S]*a script kept as a tool[\s\S]*an MCP server only[\s\S]*a skill for/,
    );
  }
  assert.match(pi, /Change only what the task needs/);
  assert.match(pi, /`abilities` finds/);
  assert.match(pi, /`codemode`/);
  assert.doesNotMatch(claude, /Change only|`abilities`|`codemode`|`read`/);
  assert.match(claude, /ToolSearch finds/);
});
