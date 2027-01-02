// The hook in the built-in skill that keeps a folder from being changed does what the skill says of it, gaps included.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vitest";
import { parseHook } from "./file.ts";
import { runHook } from "./run.ts";

const folder = mkdtempSync(join(tmpdir(), "ws-hook-example-"));
mkdirSync(join(folder, "contracts"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const page = readFileSync(
  new URL("../../../../../skills/workstation/hooks.md", import.meta.url),
  "utf8",
);
const example = [...page.matchAll(/```markdown\n([\s\S]*?)```/g)]
  .map(([, text]) => text ?? "")
  .find((text) => text.includes("on: before-tool"));

const stops = async (tool: string, given: string, from = folder) => {
  const hook = parseHook("keep", example ?? "");
  assert.ok(!("problem" in hook));
  const { stop } = await runHook(
    hook,
    {
      event: "before-tool",
      folder: from,
      tool,
      arguments: tool === "bash" ? { command: given } : { path: given },
    },
    { cwd: folder, decide: async () => ({ error: "none" }) },
  );
  return stop !== undefined;
};

test.each([
  ["write", "contracts/new.md"],
  ["edit", "contracts/2026-lease.md"],
  ["write", "x/../contracts/a.md"],
  ["write", join(folder, "contracts", "a.md")],
  ["bash", "echo x >> contracts/a.md"],
  ["bash", "echo x >contracts/a.md"],
  ["bash", "sed -i s/a/b/ contracts/2026-lease.md"],
  ["bash", "rm -rf contracts"],
  ["bash", 'rm "contracts/a.md"'],
  ["bash", "cd contracts && mv 2026-lease.md b.md"],
  ["bash", "cat contracts/a.md; rm contracts/a.md"],
  ["bash", "grep -r x contracts | tee contracts/a.md"],
  ["bash", "cat $(rm contracts/a.md)"],
  // For nothing, as the skill says.
  ["bash", "cp contracts/2026-lease.md copy.md"],
])("it stops %s %s", async (tool, given) => {
  assert.equal(await stops(tool, given), true);
});

test.each([
  ["write", "draft.md"],
  ["edit", "README.md"],
  ["write", "contracts-old/a.md"],
  ["bash", "ls -la"],
  ["bash", "npm test"],
  ["bash", "git status"],
  ["bash", "echo hi >> draft.md"],
  ["bash", "cat contracts/2026-lease.md"],
  ["bash", "ls contracts/ 2>/dev/null | head"],
  ["bash", 'git commit -m "two contracts came in"'],
  // What gets past it, as the skill says.
  ["bash", "rm -rf con*"],
  ["bash", 'find . -name "*.md" -delete'],
  ["bash", "git checkout -- ."],
])("it lets %s %s through", async (tool, given) => {
  assert.equal(await stops(tool, given), false);
});

test("a conversation that works in the folder can only read there", async () => {
  const inside = join(folder, "contracts");
  assert.equal(await stops("bash", "rm a.md", inside), true);
  assert.equal(await stops("bash", "ls", inside), false);
});
