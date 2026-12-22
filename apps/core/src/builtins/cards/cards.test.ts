// Cards and forms: what an agent sent is checked before it is shown, and what the person chose comes back as data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { ConversationInfo, Item, Page } from "@workstation/protocol";
import { signIn, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { checkAnswer, parseQuestion } from "../../tools/ask-check.ts";

let s: ScriptedCore;
let id: number;
before(async () => {
  s = await scriptedCore();
  id = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      title: "Cards",
    })
  ).body.id;
});
after(() => s.close());

const items = async (): Promise<Item[]> =>
  (await s.request<Page>("GET", `/api/conversations/${id}/messages?limit=100`))
    .body.items;

test("a card that fits is shown whole, one that does not says why", async () => {
  const html = `<p>${"long ".repeat(1000)}</p>`;
  const shown = await s.tool(id, "show_card", {
    kind: "html",
    title: "A",
    html,
  });
  assert.equal(shown.isError, false);
  assert.match(shown.text, /^Shown\.$/);
  const call = (await items())
    .flatMap((item) => (item.kind === "assistant" ? item.blocks : []))
    .findLast((block) => block.type === "toolCall");
  assert.equal(call?.type === "toolCall" && call.arguments.truncated, false);
  const calls = (await items()).flatMap((one) =>
    one.kind === "assistant"
      ? one.blocks.flatMap((block) =>
          block.type === "toolCall" ? [{ id: one.id, call: block.callId }] : [],
        )
      : [],
  );
  assert.ok(calls[0] !== undefined);
  const cookie = await signIn(s.core.url, s.core.home.token);
  const page = await fetch(
    `${s.core.url}/api/conversations/${id}/messages/${calls[0].id}/cards/${encodeURIComponent(calls[0].call)}`,
    { headers: { cookie } },
  );
  assert.equal(page.status, 200);
  const policy = page.headers.get("content-security-policy") ?? "";
  assert.match(policy, /^sandbox allow-scripts; default-src 'none'/);
  assert.doesNotMatch(policy, /same-origin/);
  assert.ok((await page.text()).endsWith(html));
  const refused = async (args: object, why: RegExp) => {
    const result = await s.tool(id, "show_card", { title: "B", ...args });
    assert.equal(result.isError, true);
    assert.match(result.text, why);
  };
  await refused(
    { kind: "chart", labels: ["a", "b"], series: [{ name: "x", values: [1] }] },
    /one value for each label/,
  );
  await refused({ kind: "table", rows: [] }, /columns/);
  await refused(
    {
      kind: "buttons",
      items: [
        { id: "a", label: "A" },
        { id: "a", label: "B" },
      ],
    },
    /ids must differ/,
  );
});

test("what the person chose reaches the agent as ids, and is not run as a command", async () => {
  const card = {
    callId: "call-1",
    title: "reply with: which",
    chosen: ["a", "c"],
  };
  const sent = await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: "#reviewer A, C",
    card,
  });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const mine = await until(
    async () =>
      (await items()).find(
        (item) => item.kind === "user" && item.card !== undefined,
      ),
    10_000,
    "the answer",
  );
  assert.deepEqual(mine.kind === "user" && mine.card, card);
  assert.equal(mine.kind === "user" && mine.text.text, "#reviewer A, C");
  // The scripted model repeats what follows "reply with:" in the text it was given.
  const reply = await until(
    async () =>
      (await items())
        .flatMap((item) => (item.kind === "assistant" ? item.blocks : []))
        .find(
          (block) => block.type === "text" && /chosen/.test(block.text.text),
        ),
    10_000,
    "the model's text",
  );
  assert.match(
    reply.type === "text" ? reply.text.text : "",
    /which": \{"chosen":\["a","c"\]\}/,
  );
});

test("a form is checked field by field, and its answer is JSON", async () => {
  const fields = [
    { id: "name", label: "Name", kind: "text" },
    { id: "size", label: "Size", kind: "number", value: "big" },
    { id: "when", label: "When", kind: "date", optional: true },
    {
      id: "where",
      label: "Where",
      kind: "multi",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    },
  ];
  const form = parseQuestion({ title: "Trip", kind: "form", fields });
  assert.ok(typeof form !== "string");
  assert.equal(form.fields?.[1]?.value, undefined, "a wrong start is left out");
  const wrong = (value: Record<string, string | number | string[]>) =>
    checkAnswer(form, { outcome: "answered", value });
  const right = { name: "Oslo", size: 2, where: ["a"] };
  assert.equal(wrong(right), undefined);
  assert.match(wrong({ ...right, name: " " }) ?? "", /Fill in Name/);
  assert.match(wrong({ ...right, when: "soon" }) ?? "", /When is not right/);
  assert.match(wrong({ ...right, where: ["z"] }) ?? "", /Where is not right/);
  assert.match(wrong({ ...right, other: "x" }) ?? "", /no such field/);
  assert.match(String(parseQuestion({ title: "T", kind: "form" })), /1 to 30/);
  assert.match(
    String(
      parseQuestion({
        title: "T",
        kind: "form",
        fields: [{ id: "a", label: "A", kind: "single" }],
      }),
    ),
    /needs options/,
  );

  const said = s.tool(id, "ask_human", { title: "Trip", kind: "form", fields });
  const asked = await until(
    async () =>
      (await s.workspace()).questions?.find((item) => item.state === "pending"),
    10_000,
    "the form",
  );
  const answer = (value: object) =>
    s.request("POST", `/api/conversations/${id}/answer`, {
      callId: asked.callId,
      answer: { outcome: "answered", value },
    });
  assert.equal((await answer({ name: "Oslo" })).status, 400);
  assert.ok((await answer(right)).status < 300);
  assert.match(
    (await said).text,
    /^The person answered: \{"name":"Oslo","size":2,"where":\["a"\]\}\./,
  );
});
