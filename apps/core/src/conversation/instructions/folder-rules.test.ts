// The instruction files of the folders an agent comes to, on both programs: with the first step into a folder, once, and
// again when one changed or a summary took it away.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Project } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import {
  fauxAssistantMessage,
  fauxToolCall,
} from "../../models/engine/ai-faux.ts";
import { allItems, assistantText, until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { foldersDown } from "./folder-rules.ts";

type Step = ["read" | "write", { path: string; content?: string }];

const own = paidProvider("own", 0);
let next: Step[] = [];
let base: string;
let folder: string;
let beside: string;
let sectionId: string | undefined;
let s: ScriptedCore;
let open: () => Promise<ScriptedCore>;
const LONG = "A long story about a boat. ".repeat(400);

const put = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};

beforeAll(async () => {
  own.next = ({ messages }) => {
    if (JSON.stringify(messages.at(-1)).includes("<conversation>"))
      return fauxAssistantMessage("They spoke of a boat.");
    const calls = next.splice(0);
    return calls.length === 0
      ? fauxAssistantMessage("Done")
      : fauxAssistantMessage(
          calls.map(([name, args]) => fauxToolCall(name, args)),
          { stopReason: "toolUse" },
        );
  };
  base = await realpath(await mkdtemp(join(tmpdir(), "ws-rules-")));
  folder = join(base, "boats");
  beside = join(base, "harbour");
  await put(join(folder, "AGENTS.md"), "Top rule.");
  await put(join(folder, "node_modules/x/AGENTS.md"), "Foreign rule.");
  await put(join(folder, "node_modules/x/a.txt"), "x");
  await put(join(beside, "AGENTS.md"), "Harbour rule.");
  await put(join(beside, "a.txt"), "x");
  await put(join(base, "away/AGENTS.md"), "Away rule.");
  await put(join(base, "away/a.txt"), "x");
  const home = join(base, "data");
  await mkdir(join(base, "account"));
  await put(join(home, "core", "credentials.json"), keysFor(own));
  open = () =>
    scriptedCore({
      home,
      userHome: join(base, "home"),
      extraProviders: [own],
      claudeEnv: { CLAUDE_CONFIG_DIR: join(base, "account") },
    });
  s = await open();
  const { body } = await s.request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  await s.request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: {
      "agent.compactionKeepRecent": "1000",
      "claudeCode.command": join(
        import.meta.dirname,
        "../../testing/fake-claude.ts",
      ),
    },
  });
  const { id } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Boats",
      folders: [folder, beside],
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

test("the folders on the way down, and none outside or of others", () => {
  assert.deepEqual(foldersDown("/a", "/a/b/c"), ["/a/b", "/a/b/c"]);
  assert.deepEqual(foldersDown("/a", "/a"), []);
  assert.equal(foldersDown("/a", "/ab"), undefined);
  assert.equal(foldersDown("/a/b", "/a"), undefined);
  assert.equal(foldersDown("/a", "/a/node_modules/x"), undefined);
});

describe.each(["pi", "claude-code"] as const)("on %s", (program) => {
  async function make(): Promise<number> {
    const { id } = (
      await s.request<{ id: number }>("POST", "/api/conversations", {
        sectionId,
      })
    ).body;
    await s.request(
      "PUT",
      `/api/conversations/${id}/model`,
      program === "pi"
        ? { provider: "own", modelId: "own-1" }
        : { provider: "claude-code", modelId: "claude-sonnet-5-6" },
    );
    return id;
  }
  /** Takes these steps in one answer, or only says something, and gives the rules that came with it, in order. */
  async function rules(id: number, steps: Step[], said = "Go") {
    const had = (await allItems(s.core.url, s.cookie, 100, id)).length;
    next = program === "pi" ? [...steps] : [];
    const lines = steps.map(
      ([name, { path, ...args }]) =>
        `NAT ${name === "read" ? "Read" : "Write"} ${JSON.stringify({ file_path: path, ...args })}`,
    );
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: program === "pi" ? said : [said, ...lines].join("\n"),
    });
    const items = await until(async () => {
      const all = await allItems(s.core.url, s.cookie, 100, id);
      const busy = (await s.workspace()).conversations.find(
        (item) => item.id === id,
      )?.busy;
      const last = all.at(-1);
      return all.length > had + 1 &&
        last?.kind === "assistant" &&
        last.stopReason === "stop" &&
        busy !== true
        ? all.slice(had)
        : undefined;
    });
    // What the record has of the results, and for Claude Code what reached it (its stand-in repeats that).
    const inRecord = items
      .flatMap((item) => (item.kind === "toolResult" ? [item.output.text] : []))
      .join("\n");
    const found = (text: string) =>
      [...text.matchAll(/^(?:Got: )?(\w+ rule(?: \d)?\.)$/gm)].map(
        ([, rule]) => rule,
      );
    if (program === "claude-code")
      assert.deepEqual(found(assistantText(items.at(-1))), found(inRecord));
    return found(inRecord);
  }

  test("each file comes with the first step into its folder, the nearest last, once", async () => {
    const at = join(folder, program);
    await put(join(at, "AGENTS.md"), "Hull rule.");
    await put(join(at, "deck/AGENTS.md"), "Deck rule.");
    await put(join(at, "deck/a.txt"), "x");
    const read: Step = ["read", { path: join(at, "deck/a.txt") }];
    const id = await make();
    assert.deepEqual(
      await rules(id, [["read", { path: join(folder, "AGENTS.md") }]]),
      ["Top rule."],
    );
    // Two at once: with one of them.
    assert.deepEqual(await rules(id, [read, read]), [
      "Hull rule.",
      "Deck rule.",
    ]);
    assert.deepEqual(await rules(id, [read]), []);
    // Changed: only that one.
    await put(join(at, "AGENTS.md"), "Hull rule 2.");
    assert.deepEqual(
      await rules(id, [["write", { path: join(at, "b.txt"), content: "b" }]]),
      ["Hull rule 2."],
    );
    // Other people's folders, and those outside the project, bring none. Another folder of the project does.
    for (const path of [
      join(folder, "node_modules/x/a.txt"),
      join(base, "away/a.txt"),
    ])
      assert.deepEqual(await rules(id, [["read", { path }]]), []);
    assert.deepEqual(
      await rules(id, [["read", { path: join(beside, "a.txt") }]]),
      ["Harbour rule."],
    );
  });

  test("what it has it still has after a restart of Core", async () => {
    const at = join(folder, `${program}-again`);
    await put(join(at, "AGENTS.md"), "Keel rule.");
    await put(join(at, "a.txt"), "x");
    const read: Step = ["read", { path: join(at, "a.txt") }];
    const id = await make();
    assert.deepEqual(await rules(id, [read]), ["Keel rule."]);
    await s.core.close();
    s = await open();
    assert.deepEqual(await rules(id, [read]), []);
  });

  test("after a summary they come again", async () => {
    const at = join(folder, `${program}-sums`);
    await put(join(at, "AGENTS.md"), "Mast rule.");
    await put(join(at, "a.txt"), "x");
    const read: Step = ["read", { path: join(at, "a.txt") }];
    const id = await make();
    assert.deepEqual(await rules(id, [read]), ["Mast rule."]);
    if (program === "pi") {
      await rules(id, [], LONG);
      await rules(id, [], LONG);
      const { body } = await s.request<{ compacted: boolean }>(
        "POST",
        `/api/conversations/${id}/compact`,
        {},
      );
      assert.equal(body.compacted, true);
    } else await rules(id, [], "SUMS UP now");
    assert.deepEqual(await rules(id, [read]), ["Mast rule."]);
    assert.deepEqual(await rules(id, [read]), []);
  });
});

test("a helper inside Claude Code gets them too, once", async () => {
  const at = join(folder, "helped");
  await put(join(at, "AGENTS.md"), "Sail rule.");
  await put(join(at, "a.txt"), "x");
  const { id } = (
    await s.request<{ id: number }>("POST", "/api/conversations", { sectionId })
  ).body;
  await s.request("PUT", `/api/conversations/${id}/model`, {
    provider: "claude-code",
    modelId: "claude-sonnet-5-6",
  });
  const read = `NAT Read ${JSON.stringify({ file_path: join(at, "a.txt") })}`;
  const ask = async () => {
    const had = (await allItems(s.core.url, s.cookie, 100, id)).length;
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: `NAT Skill ${JSON.stringify({ prompt: read })}`,
    });
    return until(async () => {
      const all = await allItems(s.core.url, s.cookie, 100, id);
      const last = all.at(-1);
      return all.length > had + 1 &&
        last?.kind === "assistant" &&
        last.stopReason === "stop"
        ? assistantText(last)
        : undefined;
    });
  };
  assert.match(await ask(), /Sail rule\./);
  // The stand-in's helper is the same one again.
  assert.doesNotMatch(await ask(), /Sail rule\./);
});
