// Several steps in one answer, on both programs: those that change something run one after another as they were asked
// for, and those that only read, or start an agent, go side by side with all others.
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

type Step = ["bash" | "read" | "write" | "agent", Record<string, string>];

const own = paidProvider("own", 0);
let next: Step[] = [];
/** How many helpers began. */
let begun = 0;
let base: string;
let folder: string;
let sectionId: string | undefined;
let s: ScriptedCore;

beforeAll(async () => {
  own.next = async ({ messages }) => {
    // Both programs' helpers are this one: each answers once another has begun too.
    if (JSON.stringify(messages.at(-1)).includes("Meet the other")) {
      const pair = Math.ceil(++begun / 2) * 2;
      const met = await until(
        async () => (begun >= pair ? true : undefined),
        5_000,
      ).catch(() => false);
      return fauxAssistantMessage(met ? "We met." : "I was alone.");
    }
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

/** A hook of the owner's that is on; what it gives switches it off. */
async function hookFor(name: string, fields: string, body: string) {
  await s.request("PUT", "/api/hooks", {
    name,
    text: `---\n${fields}\ndo: command\n---\n${body}\n`,
  });
  const hook = (await s.request<HookList>("GET", "/api/hooks")).body.hooks.find(
    (item) => item.name === name,
  );
  const turn = async (on: boolean) => {
    const { status } = await s.request("PUT", "/api/hooks/switch", {
      ...{ key: hook?.key, hash: hook?.hash },
      on,
    });
    assert.equal(status, 200);
  };
  await turn(true);
  return turn;
}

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
    name === "agent"
      ? `RUN agent ${JSON.stringify(args)}`
      : `NAT ${name.replace(/^./, (letter) => letter.toUpperCase())} ${JSON.stringify({ ...args, ...(path === undefined ? {} : { file_path: path }) })}`;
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

  test("a step sees what the ones before it wrote, and not the ones after", async () => {
    const path = join(folder, `${program}.txt`);
    await writeFile(path, "before\n");
    const results = await together(program, [
      ["read", { path }],
      ["write", { path, content: "middle\n" }],
      ["read", { path }],
      ["bash", { command: `cat ${path}; echo after > ${path}` }],
    ]);
    assert.match(results[0] ?? "", /before/);
    assert.match(results[2] ?? "", /middle/);
    assert.match(results[3] ?? "", /middle/);
    assert.equal(await readFile(path, "utf8"), "after\n");
  });

  test("a long command holds up no step that only reads", async () => {
    const path = join(folder, "still.txt");
    await writeFile(path, "Oak\n");
    const done = join(folder, `${program}.done`);
    // The command ends once the file after it was read, or gives up.
    const name = `tells-${program}`;
    const turn = await hookFor(
      name,
      "on: after-tool\ntools: read",
      `touch ${done}`,
    );
    const results = await together(program, [
      [
        "bash",
        {
          command: `for _ in $(seq 50); do [ -e ${done} ] && echo was read && exit; sleep 0.1; done; echo was held up`,
        },
      ],
      ["read", { path }],
    ]);
    await turn(false);
    assert.match(results.join("\n"), /was read/);
    assert.match(results.join("\n"), /Oak/);
  });

  test("agents started in one answer work side by side, also beside a command", async () => {
    const agent: Step = [
      "agent",
      { task: "Meet the other", model: "own/own-1" },
    ];
    const results = await together(program, [
      agent,
      agent,
      ["bash", { command: "echo beside" }],
    ]);
    assert.equal(results.filter((text) => text.includes("We met.")).length, 2);
    const only = await together(program, [agent, agent]);
    assert.equal(only.filter((text) => text.includes("We met.")).length, 2);
  });

  test("steps that only read go side by side", async () => {
    const met = join(base, `met-${program}`);
    await mkdir(met);
    // Each waits, before it reads, until the other has begun too.
    const turn = await hookFor(
      `meets-${program}`,
      "on: before-tool\ntools: read",
      [
        `touch ${met}/$$`,
        "for _ in $(seq 50); do",
        `  [ "$(ls ${met} | wc -l)" -ge 2 ] && exit 0`,
        "  sleep 0.1",
        "done",
        `echo '{"stop":"It was alone."}'`,
      ].join("\n"),
    );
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
