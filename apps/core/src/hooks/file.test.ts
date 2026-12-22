// The hook format, and what a command's output means.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHook } from "./file.ts";
import { readOutput, runHook } from "./run.ts";

const file = (fields: string, body = "echo hi") =>
  `---\n${fields}\n---\n${body}\n`;
const problem = (text: string) => {
  const hook = parseHook("x", text);
  return "problem" in hook ? hook.problem : undefined;
};

test("a hook's file is read, and a wrong one says what is wrong", () => {
  assert.deepEqual(
    parseHook(
      "guard",
      file(
        "description: Looks first.\non: before-tool\ntools: bash, write\ndo: command\ntimeout: 3",
      ),
    ),
    {
      name: "guard",
      description: "Looks first.",
      event: "before-tool",
      tools: ["bash", "write"],
      timeoutMs: 3000,
      body: "echo hi",
      action: "command",
    },
  );
  assert.match(problem("echo") ?? "", /block of fields/);
  assert.match(
    problem(file("on: sometimes\ndo: text")) ?? "",
    /"on" is one of/,
  );
  assert.match(
    problem(file("on: before-tool\ndo: decision\nthen: stop\nsay: no")) ?? "",
    /names them in "tools"/,
  );
  assert.match(
    problem(file("on: turn-end\ndo: decision\nthen: stop\nsay: no")) ?? "",
    /it is one of add/,
  );
  assert.match(
    problem(file("on: turn-end\ndo: text")) ?? "",
    /cannot be added on turn-end/,
  );
  assert.match(
    problem(file("on: before-prompt\ndo: command\ntimeout: 900")) ?? "",
    /1 to 120 seconds/,
  );
});

test("a command answers with text, effects or exit code 2; what it starts ends with it", async () => {
  assert.deepEqual(readOutput("  \n"), {});
  assert.deepEqual(readOutput("Mind the gap.\n"), { add: "Mind the gap." });
  assert.deepEqual(readOutput('{"ask": "Sure?"}'), { ask: "Sure?" });
  assert.throws(() => readOutput('{"delete": "all"}'), /means nothing here/);

  const run = (body: string, fields = "on: before-prompt\ndo: command") => {
    const hook = parseHook("x", file(fields, body));
    assert.ok(!("problem" in hook));
    return runHook(
      hook,
      { event: hook.event, text: "hello" },
      { cwd: "/", decide: async () => ({ error: "no model" }) },
    );
  };
  assert.deepEqual(await run('grep -o \'"text":"[a-z]*"\''), {
    add: '"text":"hello"',
  });
  assert.deepEqual(await run("echo not today >&2; exit 2"), {
    stop: "not today",
  });
  await assert.rejects(run("echo broken >&2; exit 1"), /code 1: broken/);
  await assert.rejects(
    run('echo \'{"stop": "no"}\'', "on: turn-end\ndo: command"),
    /cannot stop/,
  );
  const began = Date.now();
  await assert.rejects(
    run(
      "sleep 47.25 & sleep 47.25",
      "on: before-prompt\ndo: command\ntimeout: 0.3",
    ),
    /longer than 0.3 s/,
  );
  assert.ok(Date.now() - began < 5000);
  const { execFileSync } = await import("node:child_process");
  await new Promise((done) => setTimeout(done, 100));
  assert.equal(
    execFileSync("sh", ["-c", "pgrep -fc '^sleep 47.25' || true"], {
      encoding: "utf8",
    }).trim(),
    "0",
  );
});
