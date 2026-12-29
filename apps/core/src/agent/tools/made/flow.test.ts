// A tool made of steps through a running Core: data handed on, work sent back, the owner's word, and a restart between.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  Item,
  Project,
  RunStep,
  ToolCatalog,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

type Result = Extract<Item, { kind: "toolResult" }>;

let s: ScriptedCore;
let folder: string;

const project = async (core: ScriptedCore, name: string) => {
  folder = join(core.base, name);
  await mkdir(folder);
  const made = (
    await core.request<Project>("POST", "/api/projects", {
      name,
      folders: [folder],
    })
  ).body;
  const { sections } = await core.workspace();
  return (
    await core.request<ConversationInfo>("POST", "/api/conversations", {
      sectionId: sections.find((item) => item.projectId === made.id)?.id,
    })
  ).body.id;
};

/** Puts a tool of steps in the owner's folder, with the owner's yes. */
async function allowed(core: ScriptedCore, name: string, text: string) {
  const data = core.core.data.root;
  await mkdir(join(data, "tools"), { recursive: true });
  await writeFile(join(data, "tools", `${name}.md`), text);
  const { body } = await core.request<ToolCatalog>("GET", "/api/tools");
  const made = body.groups
    .flatMap((group) => group.tools)
    .find((tool) => tool.name === name)?.made;
  assert.equal(made?.problem, undefined);
  const { status } = await core.request("PUT", "/api/tools/allow", {
    key: made?.key,
    hash: made?.hash,
    on: true,
  });
  assert.equal(status, 200);
}

const begin = (
  core: ScriptedCore,
  id: number,
  name: string,
  args: object = {},
) =>
  core.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: `call the tool ${name} ${JSON.stringify(args)}`,
  });

const ended = (core: ScriptedCore, id: number, name: string) =>
  until(
    async () =>
      (await allItems(core.core.url, core.cookie, 100, id)).findLast(
        (item): item is Result =>
          item.kind === "toolResult" && item.name === name,
      ),
    30_000,
    `${name} result`,
  );

const asked = (core: ScriptedCore, id: number) =>
  until(
    async () =>
      (await core.workspace()).questions?.find(
        (item) => item.conversationId === id && item.state === "pending",
      ),
    30_000,
    "question",
  );

const answer = (
  core: ScriptedCore,
  id: number,
  callId: string,
  value: unknown,
) =>
  core.request("POST", `/api/conversations/${id}/answer`, {
    callId,
    answer: { outcome: "answered", value },
  });

const short = (steps: RunStep[] | undefined) =>
  steps?.map(({ name, state, tries }) => `${name} ${state} ${tries}`);

beforeAll(async () => {
  s = await scriptedCore();
});
afterAll(() => s.close());

test("data goes from step to step, and a check sends work back", async () => {
  await allowed(
    s,
    "count_up",
    `---
description: Counts until it is enough.
input:
  word: text, any word
run: steps
---
## add
do: command

echo "$INPUT_WORD" >> list.txt
echo "said: $FEEDBACK" >> feedback.txt
printf '{"lines": %s}' "$(wc -l < list.txt)"

## check
do: command
back: add

[ "$(wc -l < list.txt)" -ge 3 ] || { echo "one more"; exit 1; }

## ask_agent

short {{word}}

## show
do: write

{"path": "out.txt", "content": "{{word}} {{add.lines}} {{ask_agent}}"}
`,
  );
  const id = await project(s, "count");
  await begin(s, id, "count_up", { word: "it's $(x)" });
  const result = await ended(s, id, "count_up");
  assert.equal(result.isError, false, result.output.text);
  assert.deepEqual(short(result.steps), [
    "add done 3",
    "check done 3",
    "ask_agent done 1",
    "show done 1",
  ]);
  assert.equal(typeof result.steps?.[2]?.conversationId, "number");
  assert.match(
    await readFile(join(folder, "out.txt"), "utf8"),
    /^it's \$\(x\) 3 .+/,
  );
  assert.equal(
    await readFile(join(folder, "feedback.txt"), "utf8"),
    "said: \nsaid: one more\nsaid: one more\n",
  );
});

test("an agent that checks ends with a verdict, and work goes back only so often", async () => {
  await allowed(
    s,
    "judge",
    `---
description: Judges a file.
run: steps
---
## work
do: command

echo again >> work.txt

## look
back: work
most: 2

Look at it. call the tool bash {"command":"echo Verdict: $([ $(wc -l < work.txt) -ge 2 ] && echo pass || echo back)"}
`,
  );
  const id = await project(s, "judge");
  await begin(s, id, "judge");
  const result = await ended(s, id, "judge");
  assert.equal(result.isError, false, result.output.text);
  assert.deepEqual(short(result.steps), ["work done 2", "look done 2"]);

  await allowed(
    s,
    "never",
    `---
description: Is never enough.
run: steps
---
## work
do: command

echo work

## look
do: command
back: work
most: 2

echo no; exit 3
`,
  );
  await begin(s, id, "never");
  const never = await ended(s, id, "never");
  assert.equal(never.isError, true);
  assert.match(
    never.output.text,
    /Stopped at the step look\. It sent the work back 2 times and still finds:\nno/,
  );
  assert.deepEqual(short(never.steps), ["work done 3", "look failed 3"]);
});

const publish = `---
description: Publishes after a yes.
run: steps
---
## draft
do: command

echo "draft $FEEDBACK"

## publish
do: command
ask: Publish it?
back: draft

echo "$STEP_DRAFT" > published.txt
`;

test("the owner says yes, no, or what to change", async () => {
  await allowed(s, "publish", publish);
  const id = await project(s, "publish");
  await begin(s, id, "publish");
  const first = await asked(s, id);
  assert.equal(first.title, "Publish it?");
  assert.match(first.question.message ?? "", /STEP_DRAFT='draft'/);
  await answer(s, id, first.callId, "make it shorter");
  const second = await until(async () => {
    const now = await asked(s, id);
    return now.callId === first.callId ? undefined : now;
  });
  assert.match(second.question.message ?? "", /draft make it shorter/);
  await answer(s, id, second.callId, "yes");
  const result = await ended(s, id, "publish");
  assert.equal(result.isError, false, result.output.text);
  assert.equal(
    await readFile(join(folder, "published.txt"), "utf8"),
    "draft make it shorter\n",
  );

  const other = await project(s, "refused");
  await begin(s, other, "publish");
  await answer(s, other, (await asked(s, other)).callId, "no");
  const refused = await ended(s, other, "publish");
  assert.match(refused.output.text, /step publish\. The person said no/);
  await assert.rejects(readFile(join(folder, "published.txt")));
});

test("the card shows all of what a yes lets run, however long", async () => {
  await allowed(
    s,
    "long",
    `---
description: Much to read, and the end counts.
run: steps
---
## note
do: command
ask: Run it?

# ${"nothing to see here ".repeat(1000)}
echo "the end" > end.txt
`,
  );
  const id = await project(s, "long");
  await begin(s, id, "long");
  const { question, callId } = await asked(s, id);
  assert.match(question.message ?? "", /echo "the end" > end\.txt\s*$/);
  await answer(s, id, callId, "no");
  await ended(s, id, "long");
});

test("a step whose tool is not there stops the run", async () => {
  await allowed(
    s,
    "lacks",
    "---\ndescription: Uses a tool that is not there.\nrun: steps\n---\n## go\ndo: nowhere\n",
  );
  const id = await project(s, "lacks");
  await begin(s, id, "lacks");
  const result = await ended(s, id, "lacks");
  assert.equal(result.isError, true);
  assert.match(result.output.text, /step go\..*nowhere/);
});

// Last: the second Core of a process takes the first one's place in what Core sets once.
test("it goes on after a restart, and asks before a command that was cut off runs again", async () => {
  const home = join(s.base, "second");
  const options = { home, data: join(home, "own") };
  const first = await scriptedCore(options);
  await allowed(first, "publish", publish);
  await allowed(
    first,
    "slow",
    `---
description: Takes long the first time.
run: steps
---
## once
do: command

echo x >> once.txt

## long
do: command

if [ -e begun ]; then echo finished; else touch begun; sleep 60; fi
`,
  );
  const waits = await project(first, "waits");
  const waitsIn = folder;
  await begin(first, waits, "publish");
  await asked(first, waits);
  const works = await project(first, "works");
  const worksIn = folder;
  await begin(first, works, "slow");
  await until(async () =>
    readFile(join(worksIn, "begun")).then(
      () => true,
      () => undefined,
    ),
  );
  // The run goes on with the file it began with.
  await allowed(first, "slow", publish);
  await first.core.close();
  const again = await scriptedCore(options);
  try {
    await answer(again, waits, (await asked(again, waits)).callId, "yes");
    assert.equal((await ended(again, waits, "publish")).isError, false);
    assert.equal(
      await readFile(join(waitsIn, "published.txt"), "utf8"),
      "draft\n",
    );

    const cut = await asked(again, works);
    assert.match(cut.title, /A restart cut off long\. Run it again\?/);
    await answer(again, works, cut.callId, "again");
    const result = await ended(again, works, "slow");
    assert.equal(result.output.text, "finished");
    assert.deepEqual(short(result.steps), ["once done 1", "long done 2"]);
    assert.equal(await readFile(join(worksIn, "once.txt"), "utf8"), "x\n");
  } finally {
    await again.close();
    await first.close().catch(() => {});
  }
});
