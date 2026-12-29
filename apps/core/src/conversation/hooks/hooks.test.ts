// The owner's hooks at work: nothing runs without their yes, and each moment can add, change, stop and ask.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  HookInfo,
  HookList,
  HookRun,
  HookSample,
  Item,
  Page,
  Project,
  RecordPage,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

let s: ScriptedCore;
beforeAll(async () => {
  s = await scriptedCore();
  await mkdir(s.core.data.hooks, { recursive: true });
});
afterAll(() => s.close());

const list = async () =>
  (await s.request<HookList>("GET", "/api/hooks")).body.hooks;

async function hook(name: string): Promise<HookInfo> {
  const found = (await list()).find((item) => item.name === name);
  assert.ok(found, name);
  return found;
}

async function turn(name: string, on: boolean, hash?: string) {
  const found = await hook(name);
  return s.request<HookList & { error?: string }>("PUT", "/api/hooks/switch", {
    key: found.key,
    hash: hash ?? found.hash,
    on,
  });
}

/** Writes one of the owner's hooks and says yes to it. */
async function add(name: string, fields: string, body: string) {
  const saved = await s.request<unknown>("PUT", "/api/hooks", {
    name,
    text: `---\n${fields}\n---\n${body}\n`,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await turn(name, true)).status, 200);
}

const post = (id: number, text: string, more: object = {}) =>
  s.request<{ error?: string }>("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text,
    ...more,
  });

const open = async (text = "hello") => {
  const made = await s.request<ConversationInfo & { error?: string }>(
    "POST",
    "/api/conversations",
    { message: { clientId: randomUUID(), text } },
  );
  return made;
};

const items = async (id: number) =>
  (await s.request<Page>("GET", `/api/conversations/${id}/messages?limit=60`))
    .body.items;

/** The items once the conversation rests. */
const rested = async (id: number): Promise<Item[]> => {
  await until(async () => {
    const info = (await s.workspace()).conversations.find(
      (item) => item.id === id,
    );
    return info?.busySince === undefined ? true : undefined;
  });
  return items(id);
};

test("a hook runs only as the owner agreed to it, and the files its command names count", async () => {
  const script = join(s.core.data.hooks, "check.sh");
  await writeFile(script, "echo one");
  await writeFile(
    join(s.core.data.hooks, "scripted.md"),
    "---\non: before-prompt\ndo: command\n---\nbash ./check.sh\n",
  );
  const found = await until(async () =>
    (await list()).find((item) => item.name === "scripted"),
  );
  assert.equal(found.state, "off");
  assert.equal(found.when, "Before a message");
  assert.equal((await turn("scripted", true, "something else")).status, 409);
  assert.equal((await turn("scripted", true)).status, 200);
  assert.equal((await hook("scripted")).state, "on");
  await writeFile(script, "echo two");
  await until(async () =>
    (await hook("scripted")).state === "changed" ? true : undefined,
  );
  // What the owner writes themself they agree to.
  const saved = await s.request("PUT", "/api/hooks", {
    name: "scripted",
    text: "---\non: before-prompt\ndo: text\n---\nHi\n",
  });
  assert.equal(saved.status, 200);
  assert.equal((await hook("scripted")).state, "on");
  await s.request("DELETE", "/api/hooks?key=own/scripted");
  assert.ok(!(await list()).some((item) => item.name === "scripted"));
});

test("before a message: stop, ask, change and add; a failing or slow hook lets it through", async () => {
  await add(
    "guard",
    "on: before-prompt\ndo: command",
    [
      "text=$(cat)",
      'case "$text" in',
      "*secret*) echo 'That is a secret.' >&2; exit 2;;",
      '*street*) echo \'{"ask": "This holds an address."}\';;',
      '*wrong*) echo \'{"change": "hello right"}\';;',
      "*breaks*) exit 5;;",
      "*waits*) sleep 30;;",
      "esac",
    ].join("\n"),
  );
  await turn("guard", false);
  await add(
    "note",
    "on: conversation-start\ndo: text",
    "The person is in Kolkata.",
  );
  await turn("guard", true);

  const refused = await open("my secret plan");
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error, "That is a secret.");
  assert.ok(
    !(await s.workspace()).conversations.some((item) =>
      item.title.includes("secret"),
    ),
    "a refused first message leaves no conversation behind",
  );

  const id = (await open("hello there")).body.id;
  await rested(id);
  const asked = await post(id, "12 Elm street");
  assert.equal(asked.status, 428);
  assert.equal(asked.body.error, "This holds an address.");
  assert.equal(
    (await post(id, "12 Elm street", { confirmed: true })).status,
    200,
  );
  assert.equal((await post(id, "hello wrong")).status, 200);
  assert.equal((await post(id, "this breaks")).status, 200);
  const all = await rested(id);
  const said = all.flatMap((item) =>
    item.kind === "user" ? [item.text.text] : [],
  );
  assert.deepEqual(said, [
    "hello there",
    "12 Elm street",
    "hello right",
    "this breaks",
  ]);
  const { runs } = await hook("guard");
  assert.deepEqual(
    runs.slice(0, 3).map((run) => run.effect),
    ["failed", "change", "ask"],
  );
  assert.match(runs[0]?.text ?? "", /code 5/);
  assert.equal((await hook("note")).runs.length, 1);
  await turn("guard", false);
  await turn("note", false);
});

test("around a tool: stopped, changed, asked about, and its result changed", async () => {
  await add(
    "tools",
    "on: before-tool\ntools: bash\ndo: command",
    [
      "call=$(cat)",
      'case "$call" in',
      "*forbidden*) echo 'Not that one.' >&2; exit 2;;",
      '*first*) echo \'{"change": {"command": "echo second"}, "add": "Changed by a hook."}\';;',
      '*careful*) echo \'{"ask": "It says careful."}\';;',
      "esac",
    ].join("\n"),
  );
  await add(
    "results",
    "on: after-tool\ntools: bash\ndo: command",
    'grep -q token- && echo \'{"change": "(hidden)"}\' || true',
  );
  const { id } = (await open()).body;
  await rested(id);
  const blocked = await s.tool(id, "bash", { command: "echo forbidden" });
  assert.equal(blocked.isError, true);
  assert.match(blocked.text, /Not that one\./);
  const changed = await s.tool(id, "bash", { command: "echo first" });
  assert.match(changed.text, /second[\s\S]*Changed by a hook\./);
  const hidden = await s.tool(id, "bash", { command: "echo token-123" });
  assert.equal(hidden.text, "(hidden)");

  const answer = async (value: boolean) => {
    await rested(id);
    const waiting = s.tool(id, "bash", { command: "echo careful" });
    const question = await until(async () =>
      (await s.workspace()).questions?.find((item) => item.state === "pending"),
    );
    assert.equal(question.question.message, "It says careful.");
    assert.equal(
      (
        await s.request("POST", `/api/conversations/${id}/answer`, {
          callId: question.callId,
          answer: { outcome: "answered", value },
        })
      ).status,
      200,
    );
    return waiting;
  };
  const yes = await answer(true);
  assert.equal(yes.isError, false);
  assert.match(yes.text, /careful/);
  const no = await answer(false);
  assert.equal(no.isError, true);
  assert.match(no.text, /The person said no/);
  // The record has what really ran, how each ended, and the yes that let it.
  const ran = (
    await s.request<RecordPage>("GET", "/api/record?count=200")
  ).body.entries
    .filter((entry) => entry.tool === "bash" && entry.conversationId === id)
    .map(({ text, outcome, yes }) => [
      text.split("\n")[0],
      outcome,
      yes?.text?.includes("It says careful.") === true,
    ]);
  assert.deepEqual(ran, [
    ["echo careful", "refused", false],
    ["echo careful", "done", true],
    ["echo token-123", "done", false],
    ["echo second", "done", false],
    ["echo forbidden", "refused", false],
  ]);
  await turn("tools", false);
  await turn("results", false);
});

test("a hook that is late lets the tool run, and shows why", async () => {
  await add(
    "slow",
    "on: before-tool\ntools: bash\ndo: command\ntimeout: 0.2",
    "sleep 20",
  );
  const { id } = (await open()).body;
  await rested(id);
  const ran = await s.tool(id, "bash", { command: "echo went on" });
  assert.match(ran.text, /went on/);
  const [run] = (await hook("slow")).runs;
  assert.equal(run?.effect, "failed");
  assert.match(run?.text ?? "", /longer than 0.2 s/);
  await turn("slow", false);
});

test("at the end of a turn a hook sends the agent back, three times at most", async () => {
  await add("again", "on: turn-end\ndo: command", "echo Look once more.");
  const { id } = (await open()).body;
  const all = await rested(id);
  const back = all.filter(
    (item) => item.kind === "user" && item.text.text === "Look once more.",
  );
  assert.equal(back.length, 3);
  assert.equal(
    back.every((item) => item.kind === "user" && item.from?.trust === "system"),
    true,
  );
  assert.equal(all.at(-1)?.kind, "assistant");
  await turn("again", false);
});

test("a helper's task and report pass the hooks, and a project's hook waits for its own yes", async () => {
  const folder = join(s.base, "garden");
  await mkdir(join(folder, ".agents", "hooks"), { recursive: true });
  await writeFile(
    join(folder, ".agents", "hooks", "briefing.md"),
    '---\non: helper-start\ndo: command\n---\necho \'{"change": "reply with: from the hook"}\'\n',
  );
  const project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Garden",
      folders: [folder],
    })
  ).body;
  const sectionId = (await s.workspace()).sections.find(
    (item) => item.projectId === project.id,
  )?.id;
  const { id } = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      sectionId,
      message: { clientId: randomUUID(), text: "hello" },
    })
  ).body;
  await rested(id);
  const switched = await s.request("PUT", "/api/tools", {
    tools: { agent: true },
  });
  assert.equal(switched.status, 200);
  const task = { task: "reply with: from the agent" };
  assert.match((await s.tool(id, "agent", task)).text, /from the agent/);
  const found = await hook("briefing");
  assert.equal(found.state, "off");
  assert.equal(found.project, "Garden");
  assert.equal(found.key, `project:${project.id}/briefing`);
  await turn("briefing", true);
  await add("report", "on: helper-finish\ndo: text", "Check it yourself too.");
  await rested(id);
  assert.match(
    (await s.tool(id, "agent", task)).text,
    /from the hook[\s\S]*Check it yourself too\./,
  );
  // Outside the project it is not even looked at.
  const outside = (await open()).body.id;
  await rested(outside);
  assert.match((await s.tool(outside, "agent", task)).text, /from the agent/);
  await turn("report", false);
  await turn("briefing", false);
});

test("a decision asks the background model, and a try on an old message changes nothing", async () => {
  const { revision } = (
    await s.request<{ revision: string }>("GET", "/api/preferences")
  ).body;
  await s.request("PATCH", "/api/preferences", {
    revision,
    set: { "models.background": "stub/stub-1" },
  });
  await add(
    "address",
    "on: before-prompt\ndo: decision\nthen: stop\nsay: It holds your address.",
    "Does this message contain my home address?",
  );
  // The scripted model says what the message tells it to.
  const refused = await open('reply with: {"hook": "yes"}');
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error, "It holds your address.");
  const passed = await open('reply with: {"hook": "no"}');
  assert.equal(passed.status, 201);
  await rested(passed.body.id);

  const { samples } = (
    await s.request<{ samples: HookSample[] }>(
      "GET",
      "/api/hooks/samples?event=before-prompt",
    )
  ).body;
  const old = samples.find((item) => item.label.includes('"no"'));
  assert.ok(old);
  const { key } = await hook("address");
  const tried = await s.request<HookRun>("POST", "/api/hooks/try", {
    key,
    input: { ...old.input, text: 'reply with: {"hook": "yes"}' },
  });
  assert.equal(tried.body.effect, "stop");
  assert.equal((await hook("address")).runs[0]?.tried, true);
  await turn("address", false);
});

test("a hook's question outlives a restart", async () => {
  const home = await mkdtemp(join(tmpdir(), "ws-hooks-"));
  const first = await scriptedCore({ home });
  let second: ScriptedCore | undefined;
  try {
    const own = first.core.data.hooks;
    await mkdir(own, { recursive: true });
    await writeFile(
      join(own, "care.md"),
      '---\non: before-tool\ntools: bash\ndo: command\n---\necho \'{"ask": "Sure?"}\'\n',
    );
    const care = (await first.request<HookList>("GET", "/api/hooks")).body
      .hooks[0];
    await first.request("PUT", "/api/hooks/switch", {
      key: care?.key,
      hash: care?.hash,
      on: true,
    });
    const { id } = (
      await first.request<ConversationInfo>("POST", "/api/conversations", {
        message: {
          clientId: randomUUID(),
          text: 'call the tool bash {"command": "echo after the restart"}',
        },
      })
    ).body;
    const pending = async (from: ScriptedCore) =>
      until(async () =>
        (await from.workspace()).questions?.find(
          (item) => item.state === "pending",
        ),
      );
    await pending(first);
    await first.core.close();
    const again = await scriptedCore({ home });
    second = again;
    const question = await pending(again);
    await until(async () => {
      const { status } = await again.request(
        "POST",
        `/api/conversations/${id}/answer`,
        {
          callId: question.callId,
          answer: { outcome: "answered", value: true },
        },
      );
      return status === 200 ? true : undefined;
    });
    const result = await until(async () =>
      (
        await again.request<Page>("GET", `/api/conversations/${id}/messages`)
      ).body.items.find((item) => item.kind === "toolResult"),
    );
    assert.match(
      result.kind === "toolResult" ? result.output.text : "",
      /after the restart/,
    );
  } finally {
    await second?.close();
    await rm(first.base, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  }
});
