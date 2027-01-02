import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  failureOf,
  type Item,
  type SubscriptionUsage,
} from "@workstation/protocol";
import { test, vi } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import {
  type AssistantMessage,
  createAssistantMessageEventStream,
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  type MutableModels,
  type Provider,
} from "../engine/ai.ts";
import {
  ACCOUNT_HEADER,
  limitReached,
  windowsInEvent,
  windowsInHeaders,
} from "./plan-windows.ts";
import { Subscriptions } from "./subscriptions.ts";

const NOW = Date.UTC(2026, 11, 22, 9);
const LIMIT = "subscription_sharing_usage_limit_exceeded";

test("reads the plan's windows from Claude's and ChatGPT's answers", () => {
  assert.deepEqual(
    windowsInHeaders({
      "anthropic-ratelimit-unified-5h-utilization": "0.42",
      "anthropic-ratelimit-unified-5h-reset": "1797940000",
      "anthropic-ratelimit-unified-7d-utilization": "0.1",
    }),
    [
      { hours: 5, usedPercent: 42, resetsAt: 1797940000000 },
      { hours: 168, usedPercent: 10 },
    ],
  );
  assert.deepEqual(
    windowsInHeaders({
      "x-codex-primary-used-percent": "91",
      "x-codex-primary-window-minutes": "300",
      "x-codex-primary-reset-at": "1797940000",
    }),
    [{ hours: 5, usedPercent: 91, resetsAt: 1797940000000 }],
  );
  assert.deepEqual(
    windowsInEvent({
      type: "codex.rate_limits",
      rate_limits: {
        primary: { used_percent: 3, window_minutes: 10080 },
        secondary: null,
      },
    }),
    [{ hours: 168, usedPercent: 3 }],
  );
  assert.deepEqual(
    windowsInHeaders({ "x-codex-primary-used-percent": "" }),
    [],
  );
  assert.deepEqual(windowsInEvent({ type: "response.created" }), []);
});

test("tells a reached limit from a short rate limit", () => {
  const response = (headers: Record<string, string>) => ({
    status: 429,
    headers,
  });
  assert.equal(
    limitReached("429 rate_limit_error", response({}), NOW),
    undefined,
  );
  assert.equal(
    limitReached("429", response({ "retry-after": "20" }), NOW),
    undefined,
  );
  assert.equal(limitReached("overloaded", undefined, NOW), undefined);
  assert.deepEqual(
    limitReached(
      "429",
      response({
        "anthropic-ratelimit-unified-status": "rejected",
        "anthropic-ratelimit-unified-reset": String(NOW / 1000 + 3600),
      }),
      NOW,
    ),
    { until: NOW + 3_600_000, known: true },
  );
  assert.deepEqual(
    limitReached(
      "You have hit your ChatGPT usage limit (plus plan). Try again in ~15 min.",
      undefined,
      NOW,
    ),
    { until: NOW + 900_000, known: true },
  );
  assert.equal(limitReached(LIMIT, undefined, NOW)?.known, false);
});

type Answers = { provider: string; calls: string[]; next: FauxResponseFactory };

/** A faux subscription with one model at a price, which answers with whatever `answers.next` gives. */
function plan(id: string, price: number): Provider & { answers: Answers } {
  const faux = fauxProvider({
    provider: id,
    models: [
      {
        id: `${id}-1`,
        cost: { input: price, output: price, cacheRead: 0, cacheWrite: 0 },
      },
    ],
  });
  const answers: Answers = {
    provider: id,
    calls: [],
    next: () => fauxAssistantMessage(`from ${id}`),
  };
  const step: FauxResponseFactory = (...args) => {
    faux.appendResponses([step]);
    answers.calls.push(args[3].id);
    return answers.next(...args);
  };
  faux.setResponses([step]);
  return {
    ...faux.provider,
    name: id.toUpperCase(),
    auth: {
      oauth: {
        name: id,
        isSubscription: true,
        login: async () => {
          throw new Error("signed in already");
        },
        refresh: async (credential) => credential,
        toAuth: async (credential) => ({ apiKey: credential.access }),
      },
    },
    answers,
  };
}

const outOfPlan = () =>
  fauxAssistantMessage([], { stopReason: "error", errorMessage: LIMIT });

/** Three plans behind one `Subscriptions`: `near` is closest in price to `main`. */
async function setup(
  used: Record<string, number> = {},
  apiKeys: string[] = [],
  switchAt = 90,
  near = "near",
) {
  const folder = await mkdtemp(join(tmpdir(), "ws-subscriptions-"));
  const plans = [plan("main", 10), plan("far", 1), plan(near, 9)] as const;
  let now = NOW;
  const by = (id: string) => plans.find((item) => item.id === id);
  const models = {
    getProvider: (id: string) => by(id),
    getModel: (id: string, model: string) =>
      by(id)
        ?.getModels()
        .find((item) => item.id === model),
    streamSimple: ((model, context, options) => {
      const share = used[model.provider];
      if (share !== undefined)
        void options?.onResponse?.(
          {
            status: 200,
            headers: {
              "x-codex-primary-used-percent": String(share),
              "x-codex-primary-window-minutes": "300",
              "x-codex-primary-reset-at": String(NOW / 1000 + 3600),
            },
          },
          model,
        );
      return (by(model.provider) as Provider).streamSimple(
        model,
        context as never,
        options,
      );
    }) as Parameters<typeof Subscriptions.open>[0]["models"]["streamSimple"],
  } as unknown as Parameters<typeof Subscriptions.open>[0]["models"];
  const options = {
    path: join(folder, "subscriptions.json"),
    models,
    picker: () => ["far/far-1", "main/main-1", `${near}/${near}-1`],
    switchAt: () => switchAt,
    isSubscription: async (id: string) => !apiKeys.includes(id),
    log: silentLogger,
    now: () => now,
  };
  const subscriptions = await Subscriptions.open(options);
  const main = models.getModel("main", "main-1");
  assert.ok(main);
  const ask = (history: AssistantMessage[] = []) =>
    models
      .streamSimple(main, {
        messages: [...history, { role: "user", content: "hi", timestamp: NOW }],
      })
      .result();
  return {
    ask,
    folder,
    subscriptions,
    models,
    answers: Object.fromEntries(plans.map((p) => [p.id, p.answers])) as Record<
      string,
      Answers
    >,
    used,
    later: (ms: number) => {
      now += ms;
    },
    close: async () => {
      // What it still writes would come back into the folder.
      await subscriptions.close();
      await rm(folder, { recursive: true, force: true });
    },
  };
}

test("a reached limit never moves work to another account at the same provider", async () => {
  const s = await setup({}, [], 90, "main~2");
  try {
    (s.answers.main as Answers).next = outOfPlan;
    assert.equal((await s.ask()).provider, "far");
    assert.equal(s.answers["main~2"]?.calls.length, 0);
  } finally {
    await s.close();
  }
});

test("what an answer says counts for the account it began on, also after another was chosen", async () => {
  const s = await setup();
  try {
    const high: string[] = [];
    let used = "";
    let response = {};
    const path = join(s.folder, "accounts.json");
    const answers = {
      streamSimple: ((model, _context, options) => {
        const stream = createAssistantMessageEventStream();
        void (async () => {
          used = "1";
          subscriptions.swap("main", "", "1");
          await options?.onResponse?.(
            { status: 200, headers: response as Record<string, string> },
            model,
          );
          stream.push({
            type: "error",
            reason: "error",
            error: fauxAssistantMessage([], {
              stopReason: "error",
              errorMessage: "You've hit your weekly limit · resets Mon",
            }),
          });
        })();
        return stream;
      }) as MutableModels["streamSimple"],
      getModel: s.models.getModel,
      getProvider: s.models.getProvider,
    };
    const subscriptions = await Subscriptions.open({
      path,
      models: answers,
      picker: () => [],
      switchAt: () => 90,
      isSubscription: async () => true,
      accountOf: () => used,
      onHigh: (_, { out }) => high.push(out ? "out" : "high"),
      log: silentLogger,
      now: () => NOW,
    });
    response = {
      [ACCOUNT_HEADER]: "",
      "anthropic-ratelimit-unified-5h-utilization": "0.96",
    };
    const model = answers.getModel("main", "main-1");
    assert.ok(model);
    await answers.streamSimple(model, { messages: [] }).result();
    const old = subscriptions.ofAccount("main", "", used);
    assert.equal(old.windows[0]?.usedPercent, 96);
    assert.ok(old.out);
    const now = subscriptions.ofAccount("main", "1", used);
    assert.deepEqual(
      [now.windows[0]?.usedPercent, now.out],
      [undefined, undefined],
    );
    assert.deepEqual(high, []);
    // Work with an account of its own goes by that one's plan, and is counted there.
    const asked = { provider: "main", id: "main-1" };
    assert.equal(await subscriptions.planOf(asked), undefined);
    assert.equal(
      (await subscriptions.planOf({ ...asked, account: "" }))?.usedPercent,
      100,
    );
    const spent = (account: string) =>
      subscriptions.ofAccount("main", account, used).windows[0]?.tokens ?? 0;
    const before = [spent(""), spent("1")];
    subscriptions.spentBy("main", "", 50);
    subscriptions.spentBy("main", undefined, 7);
    assert.deepEqual(
      [spent(""), spent("1")],
      [(before[0] ?? 0) + 50, (before[1] ?? 0) + 7],
    );
    await subscriptions.close();
  } finally {
    await s.close();
  }
});

test("pages are told of a change at once, of more a second later in one go, and of none when nothing changed", async () => {
  const s = await setup({ main: 40 });
  let told = 0;
  const stop = s.subscriptions.subscribe(() => told++);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const say = (usedPercent: number) =>
      s.subscriptions.told("main", "1", "", [{ hours: 5, usedPercent }]);
    say(40);
    assert.equal(told, 1);
    say(41);
    say(42);
    assert.equal(told, 1);
    vi.advanceTimersByTime(1000);
    assert.equal(told, 2);
    vi.advanceTimersByTime(5000);
    say(42);
    assert.equal(told, 2);
    // Another account answers now, so the same page shows another one's numbers.
    s.subscriptions.swap("main", "", "1");
    assert.equal(told, 3);
    stop();
    vi.advanceTimersByTime(1000);
    say(50);
    assert.equal(told, 3);
  } finally {
    vi.useRealTimers();
    await s.close();
  }
});

test("a reached limit moves the same request to the closest model, until it may be tried again", async () => {
  const s = await setup();
  try {
    (s.answers.main as Answers).next = outOfPlan;
    const first = await s.ask();
    assert.equal(first.stopReason, "stop");
    assert.equal(first.provider, "near");
    await s.ask();
    // It is not asked again while it is out.
    assert.equal(s.answers.main?.calls.length, 1);
    const [main] = await s.subscriptions.list(["main"]);
    assert.equal(main?.out?.known, false);
    assert.equal(main?.standIn, "near/near-1");
    assert.match(s.subscriptions.line() ?? "", /MAIN reached its usage limit/);
    (s.answers.main as Answers).next = () => fauxAssistantMessage("back");
    s.later(31 * 60_000);
    assert.equal((await s.ask()).provider, "main");
    assert.equal(s.subscriptions.line(), undefined);
  } finally {
    await s.close();
  }
});

test("never moves to an API key, and gives the provider's error when nothing has room", async () => {
  const s = await setup({}, ["near", "far"]);
  try {
    (s.answers.main as Answers).next = outOfPlan;
    const answer = await s.ask();
    assert.equal(answer.stopReason, "error");
    assert.match(answer.errorMessage ?? "", new RegExp(LIMIT));
    assert.equal(failureOf(answer.errorMessage ?? "").kind, "limit");
    // When the provider says until when, the error does too.
    (s.answers.main as Answers).next = () =>
      fauxAssistantMessage([], {
        stopReason: "error",
        errorMessage: `${LIMIT} Try again in ~30 min.`,
      });
    assert.match(
      (await s.ask()).errorMessage ?? "",
      /Resets at 2026-12-22T09:30Z\./,
    );
    assert.equal(s.answers.near?.calls.length, 0);
    assert.equal(s.answers.far?.calls.length, 0);
  } finally {
    await s.close();
  }
});

test("other failures stay with the chosen model", async () => {
  const s = await setup();
  try {
    (s.answers.main as Answers).next = () =>
      fauxAssistantMessage([], {
        stopReason: "error",
        errorMessage: "429 rate limit",
      });
    assert.equal((await s.ask()).errorMessage, "429 rate limit");
    assert.equal(s.answers.near?.calls.length, 0);
  } finally {
    await s.close();
  }
});

test("from the chosen share used, new work starts elsewhere and running work stays", async () => {
  const s = await setup({ main: 62 }, [], 60);
  try {
    const running = await s.ask();
    assert.equal(running.provider, "main");
    assert.match(s.subscriptions.line() ?? "", /62% of its 5-hour allowance/);
    assert.equal((await s.ask([running])).provider, "main");
    const moved = await s.ask();
    assert.equal(moved.provider, "near");
    assert.equal((await s.ask([moved])).provider, "near");
    // The window started over.
    s.later(61 * 60_000);
    s.used.main = 1;
    assert.equal((await s.ask()).provider, "main");
  } finally {
    await s.close();
  }
});

test("a limit met part-way through an answer ends it as one to try again", async () => {
  const s = await setup();
  try {
    (s.answers.main as Answers).next = () =>
      fauxAssistantMessage("half an ans", {
        stopReason: "error",
        errorMessage: LIMIT,
      });
    const answer = await s.ask();
    assert.equal(answer.stopReason, "error");
    assert.match(answer.errorMessage ?? "", /going on with near\/near-1/);
    assert.equal((await s.ask()).provider, "near");
  } finally {
    await s.close();
  }
});

test("counts tokens per window and keeps them across a restart", async () => {
  const s = await setup();
  try {
    await s.ask();
    s.later(6 * 60 * 60_000);
    const spent = (await s.ask()).usage.totalTokens;
    assert.ok(spent > 0);
    const [main] = await s.subscriptions.list(["main"]);
    assert.equal(main?.windows[0]?.tokens, spent);
    assert.equal(main?.windows[1]?.tokens, spent * 2);
    await new Promise((done) => setTimeout(done, 250));
    await s.subscriptions.close();
    const kept = JSON.parse(
      await readFile(join(s.folder, "subscriptions.json"), "utf8"),
    );
    assert.equal(Object.keys(kept.main.spent).length, 2);
  } finally {
    await s.close();
  }
});

test("a conversation in Core carries on through a reached limit, with its model unchanged", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-subscriptions-core-"));
  const main = plan("main", 10);
  const near = plan("near", 9);
  main.answers.next = outOfPlan;
  const home = join(base, "data");
  await mkdir(join(home, "core"), { recursive: true });
  const credential = {
    type: "oauth",
    access: "a",
    refresh: "r",
    expires: Date.now() + 3_600_000,
  };
  await writeFile(
    join(home, "core", "credentials.json"),
    JSON.stringify({
      version: 1,
      credentials: { main: credential, near: credential },
    }),
  );
  const s = await scriptedCore({ home, extraProviders: [main, near] });
  try {
    const { revision } = (
      await s.request<{ revision: string }>("GET", "/api/preferences")
    ).body;
    await s.request("PATCH", "/api/preferences", {
      revision,
      set: { "models.enabled": ["main/main-1", "near/near-1"] },
    });
    const id = (await s.workspace()).coordinator;
    const chosen = await s.request("PUT", `/api/conversations/${id}/model`, {
      provider: "main",
      modelId: "main-1",
    });
    assert.equal(chosen.status, 200);
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: "00000000-0000-4000-8000-000000000001",
      text: "hello",
    });
    const cookie = await signIn(s.core.url, s.core.home.token);
    const answer = await until(
      async () =>
        (await allItems(s.core.url, cookie, 100, id)).find(
          (item): item is Extract<Item, { kind: "assistant" }> =>
            item.kind === "assistant",
        ),
      30_000,
      "the answer",
    );
    assert.match(JSON.stringify(answer), /from near/);
    const athena = (await s.workspace()).conversations.find(
      (item) => item.id === id,
    );
    assert.equal(athena?.model?.provider, "main");
    const { subscriptions } = (
      await s.request<{ subscriptions: SubscriptionUsage[] }>(
        "GET",
        "/api/usage/subscriptions",
      )
    ).body;
    const shown = subscriptions.find((item) => item.provider === "main");
    assert.equal(shown?.standIn, "near/near-1");
    assert.ok(shown?.out);
  } finally {
    await s.close();
    await rm(base, { recursive: true, force: true });
  }
});
