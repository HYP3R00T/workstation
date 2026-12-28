// The limits on what models may cost: what counts, what a yes is worth, and what waits for one in a running Core.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Item, SpendingState } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { allItems, until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import {
  fauxAssistantMessage,
  fauxToolCall,
  type MutableModels,
} from "../engine/ai.ts";
import { type Limits, Spending } from "./spending.ts";

const HOUR = 3_600_000;

async function meter(limits: Limits, plan = 0) {
  const folder = await mkdtemp(join(tmpdir(), "ws-spending-"));
  let now = new Date(2026, 11, 22, 9).getTime();
  const resetsAt = now + HOUR;
  const models = {
    streamSimple: () => undefined,
    generateImages: async () => ({ usage: { cost: { total: 3 } } }),
    classify: async () => ({}),
    fetchDeferred: async () => ({}),
  } as unknown as MutableModels;
  const open = () =>
    Spending.open({
      path: join(folder, "spending.json"),
      models,
      limits: () => limits,
      isSubscription: async (provider) => provider === "plan",
      planOf: async () => ({
        provider: "plan",
        name: "Plan",
        usedPercent: plan,
        resetsAt,
      }),
      log: silentLogger,
      now: () => now,
    });
  return {
    spending: await open(),
    open,
    /** Spends $3 with a paid key. */
    spend: (provider = "paid") =>
      models.generateImages({ provider } as never, {} as never),
    later: (ms: number) => {
      now += ms;
    },
    close: () => rm(folder, { recursive: true, force: true }),
  };
}
const PAID = { provider: "paid", id: "m", cost: { input: 1, output: 5 } };

test("a yes is worth the limit once more, and a new day starts over", async () => {
  const s = await meter({ day: 5, month: 0, share: 100 });
  try {
    await s.spend();
    // A subscription costs nothing by the request.
    await s.spend("plan");
    assert.equal(await s.spending.reached(PAID, "background"), undefined);
    await s.spend();
    const reached = await s.spending.reached(PAID, "background");
    assert.match(reached?.text ?? "", /^Today's limit of \$5 .* \$6 spent\.$/);
    // A model that costs nothing always goes.
    assert.equal(
      await s.spending.reached(
        { provider: "own", id: "m", cost: { input: 0, output: 0 } },
        "background",
      ),
      undefined,
    );
    // The owner's yes to their own message is none for work without them.
    await s.spending.yes(reached?.key ?? "", "owner");
    assert.equal(await s.spending.reached(PAID, "owner"), undefined);
    assert.ok(await s.spending.reached(PAID, "background"));
    await s.spending.yes(reached?.key ?? "", "background");
    assert.equal(await s.spending.reached(PAID, "background"), undefined);
    await s.spend();
    await s.spend();
    assert.ok(await s.spending.reached(PAID, "background"));
    assert.ok(await s.spending.reached(PAID, "owner"));
    await s.spending.close();
    // It is remembered across a restart.
    const again = await s.open();
    assert.equal(again.state().today, 12);
    s.later(24 * HOUR);
    assert.equal(await again.reached(PAID, "background"), undefined);
    assert.equal(again.state().month, 12);
  } finally {
    await s.close();
  }
});

test("the month counts too, and a yes to it does not lift the day", async () => {
  const s = await meter({ day: 2, month: 3, share: 100 });
  try {
    await s.spend();
    const month = await s.spending.reached(PAID, "background");
    assert.match(month?.text ?? "", /^This month's/);
    await s.spending.yes(month?.key ?? "", "background");
    const day = await s.spending.reached(PAID, "background");
    assert.match(day?.text ?? "", /^Today's/);
  } finally {
    await s.close();
  }
});

test("work without the owner stops at its share of a plan, the owner's own does not", async () => {
  const s = await meter({ day: 0, month: 0, share: 80 }, 83);
  const model = { ...PAID, provider: "plan" };
  try {
    assert.equal(await s.spending.reached(model, "owner"), undefined);
    const found = await s.spending.reached(model, "background");
    assert.match(found?.text ?? "", /Plan is 83% used, .* 80% of it/);
    await s.spending.yes(found?.key ?? "", "background");
    assert.equal(await s.spending.reached(model, "background"), undefined);
  } finally {
    await s.close();
  }
});

const paid = paidProvider("paid", 2);
let s: ScriptedCore;
let base: string;
let athena: number;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-spending-core-"));
  const home = join(base, "data");
  await mkdir(join(home, "core"), { recursive: true });
  await writeFile(join(home, "core", "credentials.json"), keysFor(paid));
  s = await scriptedCore({
    home,
    extraProviders: [paid],
    adminMode: "full",
  });
  athena = (await s.workspace()).coordinator;
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});

async function set(values: Record<string, unknown>) {
  const { revision } = (
    await s.request<{ revision: string }>("GET", "/api/preferences")
  ).body;
  const { status } = await s.request("PATCH", "/api/preferences", {
    revision,
    set: values,
  });
  assert.equal(status, 200);
}
const send = (id: number, text: string, confirmed?: true) =>
  s.request<{ error?: string }>("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text,
    ...(confirmed === undefined ? {} : { confirmed }),
  });
const answers = async (id: number) =>
  (await allItems(s.core.url, s.cookie, 100, id)).filter(
    (item): item is Extract<Item, { kind: "assistant" }> =>
      item.kind === "assistant",
  );
const answered = (id: number, count: number) =>
  until(
    async () =>
      (await answers(id)).length >= count &&
      !(await s.workspace()).conversations.find((item) => item.id === id)?.busy,
    20_000,
    `${count} answers in ${id}`,
  );
const waiting = () =>
  until(
    async () => (await s.workspace()).spending?.[0],
    20_000,
    "something waits",
  );
async function runWithoutOwner(prompt: string) {
  const { body } = await s.request<{ id: string }>("POST", "/api/schedules", {
    prompt,
    when: { kind: "every", amount: 1000, unit: "hours" },
    where: { kind: "conversation", conversationId: athena },
  });
  const run = await s.request("POST", `/api/schedules/${body.id}/run`);
  assert.equal(run.status, 200);
}

test("no agent changes a limit, whatever its Admin mode", async () => {
  const said = await s.tool(athena, "admin_settings", {
    action: "set",
    key: "spending.day",
    value: "0",
  });
  assert.ok(said.isError);
  assert.match(said.text, /Only the person changes/);
});

test("at the limit work waits until the owner lets it go on, and their own message asks first", async () => {
  const chosen = await s.request("PUT", `/api/conversations/${athena}/model`, {
    provider: "paid",
    modelId: "paid-1",
  });
  assert.equal(chosen.status, 200);
  await set({ "spending.day": "1" });
  const start = (await answers(athena)).length;
  assert.equal((await send(athena, "first")).status, 200);
  await answered(athena, start + 1);
  const state = await s.request<SpendingState>("GET", "/api/usage/spending");
  assert.deepEqual(state.body, { today: 2, month: 2, dayLimit: 1 });

  // Their next one: a clear warning, and it goes through on a yes.
  const asked = await send(athena, "second");
  assert.equal(asked.status, 428);
  assert.match(asked.body.error ?? "", /limit of \$1 .* \$2 spent/);
  assert.equal((await send(athena, "second", true)).status, 200);
  await answered(athena, start + 2);

  // Work without them asks no model before the yes.
  const before = paid.asked.length;
  await runWithoutOwner("tidy up");
  const wait = await waiting();
  assert.deepEqual(wait.conversations, [athena]);
  assert.equal(paid.asked.length, before);
  const on = await s.request("POST", "/api/spending/go-on", { id: wait.id });
  assert.equal(on.status, 200);
  await answered(athena, start + 3);
  assert.equal((await s.workspace()).spending, undefined);
  assert.match(paid.asked.at(-1) ?? "", /tidy up/);
});

test("raising the limit lets what waits go on, and Stop ends it without a request", async () => {
  const start = (await answers(athena)).length;
  await runWithoutOwner("again");
  await waiting();
  const before = paid.asked.length;
  await s.request("POST", `/api/conversations/${athena}/stop`);
  await until(
    async () => (await s.workspace()).spending === undefined,
    10_000,
    "nothing waits",
  );
  assert.equal(paid.asked.length, before);
  await runWithoutOwner("once more");
  await waiting();
  await set({ "spending.day": "50" });
  await until(
    async () => paid.asked.at(-1)?.includes("once more"),
    10_000,
    "the raised limit",
  );
  await answered(athena, start + 1);
});

test("a helper the owner's own message waits for goes with it", async () => {
  // A yes is worth the limit once more: enough for these three requests.
  await set({ "spending.day": "8" });
  const { id } = (
    await s.request<{ id: number }>("POST", "/api/conversations", {})
  ).body;
  await s.request("PUT", `/api/conversations/${id}/model`, {
    provider: "paid",
    modelId: "paid-1",
  });
  let started = false;
  paid.next = () => {
    const first = !started;
    started = true;
    return first
      ? fauxAssistantMessage([fauxToolCall("agent", { task: "look around" })], {
          stopReason: "toolUse",
        })
      : fauxAssistantMessage("Paid answer");
  };
  assert.equal((await send(id, "ask a helper")).status, 428);
  assert.equal((await send(id, "ask a helper", true)).status, 200);
  await answered(id, 2);
  assert.ok(paid.asked.some((text) => text.includes("look around")));
  assert.equal((await s.workspace()).spending, undefined);
});
