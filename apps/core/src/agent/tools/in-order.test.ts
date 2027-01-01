// Several steps in one answer: those that change something run one after another as they were asked for, on both
// programs, and those that only read run side by side.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookList, Project } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import {
  fauxAssistantMessage,
  fauxToolCall,
} from "../../models/engine/ai-faux.ts";
import { allItems, until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

type Step = ["bash" | "read" | "write", Record<string, string>];

const own = paidProvider("own", 0);
let next: Step[] = [];
let base: string;
let folder: string;
let sectionId: string | undefined;
let s: ScriptedCore;

beforeAll(async () => {
  own.next = () => {
    const calls = next.splice(0);
    return calls.length === 0
      ? fauxAssistantMessage("Done")
      : fauxAssistantMessage(
          calls.map(([name, args]) => fauxToolCall(name, args)),
          { stopReason: "toolUse" },
        );
  };
  base = await realpath(await mkdtemp(join(tmpdir(), "ws-order-")));
  folder = join(base, "boats");
  const home = join(base, "data");
  for (const path of [folder, join(home, "core"), join(base, "account")])
    await mkdir(path, { recursive: true });
  await writeFile(join(home, "core", "credentials.json"), keysFor(own));
  s = await scriptedCore({
    home,
    userHome: join(base, "home"),
    extraProviders: [own],
    claudeEnv: { CLAUDE_CONFIG_DIR: join(base, "account") },
  });
  const { body } = await s.request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  await s.request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: {
      "claudeCode.command": join(
        import.meta.dirname,
        "../../testing/fake-claude.ts",
      ),
    },
  });
  const { id } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Boats",
      folders: [folder],
    })
  ).body;
  sectionId = (await s.workspace()).sections.find(
    (item) => item.projectId === id,
  )?.id;
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});

/** Has the model ask for these in one answer, and gives what each came to. */
async function together(
  program: "pi" | "claude-code",
  steps: Step[],
): Promise<string[]> {
  const { id } = (
    await s.request<{ id: number }>("POST", "/api/conversations", { sectionId })
  ).body;
  await s.request(
    "PUT",
    `/api/conversations/${id}/model`,
    program === "pi"
      ? { provider: "own", modelId: "own-1" }
      : { provider: "claude-code", modelId: "claude-sonnet-5-6" },
  );
  next = program === "pi" ? [...steps] : [];
  const theirs = ([name, { path, ...args }]: Step) =>
    `NAT ${name.replace(/^./, (letter) => letter.toUpperCase())} ${JSON.stringify({ ...args, ...(path === undefined ? {} : { file_path: path }) })}`;
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: program === "pi" ? "Go" : steps.map(theirs).join("\n"),
  });
  return until(async () => {
    const found = (await allItems(s.core.url, s.cookie, 100, id)).flatMap(
      (item) => (item.kind === "toolResult" ? [item.output.text] : []),
    );
    const busy = (await s.workspace()).conversations.find(
      (item) => item.id === id,
    )?.busy;
    return found.length === steps.length && busy !== true ? found : undefined;
  });
}

describe.each(["pi", "claude-code"] as const)("on %s", (program) => {
  test("steps that change something wait for each other, in order", async () => {
    const log = join(folder, `${program}.log`);
    const slow = (name: string): Step => [
      "bash",
      {
        command: `echo ${name} begins >> ${log}; sleep 0.3; echo ${name} ends >> ${log}`,
      },
    ];
    await together(program, [slow("one"), slow("two"), slow("three")]);
    assert.deepEqual((await readFile(log, "utf8")).trim().split("\n"), [
      ...["one begins", "one ends"],
      ...["two begins", "two ends"],
      ...["three begins", "three ends"],
    ]);
  });

  test("a step sees what the ones before it did, and not the ones after", async () => {
    const path = join(folder, `${program}.txt`);
    await writeFile(path, "before\n");
    const results = await together(program, [
      ["read", { path }],
      ["bash", { command: `sleep 0.3; echo middle > ${path}` }],
      ["read", { path }],
      ["write", { path, content: "after\n" }],
    ]);
    assert.match(results[0] ?? "", /before/);
    assert.match(results[2] ?? "", /middle/);
    assert.equal(await readFile(path, "utf8"), "after\n");
  });

  test("steps that only read go side by side", async () => {
    const met = join(base, `met-${program}`);
    await mkdir(met);
    // Each waits, before it reads, until the other has begun too.
    const text = [
      "---\non: before-tool\ntools: read\ndo: command\n---",
      `touch ${met}/$$`,
      "for _ in $(seq 50); do",
      `  [ "$(ls ${met} | wc -l)" -ge 2 ] && exit 0`,
      "  sleep 0.1",
      "done",
      `echo '{"stop":"It was alone."}'`,
      "",
    ].join("\n");
    const name = `meets-${program}`;
    await s.request("PUT", "/api/hooks", { name, text });
    const hook = (
      await s.request<HookList>("GET", "/api/hooks")
    ).body.hooks.find((item) => item.name === name);
    const turn = (on: boolean) =>
      s.request("PUT", "/api/hooks/switch", {
        key: hook?.key,
        hash: hook?.hash,
        on,
      });
    assert.equal((await turn(true)).status, 200);
    const path = join(folder, "plan.txt");
    await writeFile(path, "Oak\n");
    const results = await together(program, [
      ["read", { path }],
      ["read", { path }],
    ]);
    await turn(false);
    assert.equal(results.length, 2);
    for (const result of results) assert.match(result, /Oak/);
  });
});
