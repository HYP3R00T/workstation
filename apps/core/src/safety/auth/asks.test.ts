// A browser that asks to be signed in: what the owner sees of it, who may say yes, and what asking alone does not give.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AskedSignIn,
  ClaimedSignIn,
  RecordPage,
  Session,
} from "@workstation/protocol";
import { PAGE_KEY } from "@workstation/protocol/names";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { client, EventStream, signIn } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { ASK_TTL_MS, SignInAsks } from "./asks.ts";
import { Auth } from "./auth.ts";

const DAY = 24 * 60 * 60 * 1000;

test("a request ends after five minutes, is given once, and few wait at a time", () => {
  let now = 1_000;
  const asks = new SignInAsks(
    () => now,
    () => {},
  );
  const [one, two, three] = [asks.ask("a"), asks.ask("b"), asks.ask("c")];
  assert.ok(one && two && three);
  assert.match(one.code, /^\d{6}$/);
  assert.equal(new Set([one.code, two.code, three.code]).size, 3);
  assert.equal(asks.ask("d"), undefined);
  assert.equal(JSON.stringify(asks.list()).includes(one.secret), false);

  assert.equal(asks.claim(one.secret), "waiting");
  assert.equal(asks.settle(one.id, true)?.code, one.code);
  assert.equal(asks.settle(one.id, true), undefined);
  assert.equal(asks.claim(one.secret), "allowed");
  assert.equal(asks.claim(one.secret), "ended");

  asks.settle(two.id, false);
  assert.equal(asks.claim(two.secret), "ended");
  // What the owner sees is not enough to take it.
  assert.equal(asks.claim(three.id), "ended");
  assert.equal(asks.claim(three.code), "ended");

  now += ASK_TTL_MS;
  assert.equal(asks.settle(three.id, true), undefined);
  assert.equal(asks.claim(three.secret), "ended");
});

test("a sign-in that is used starts its 30 days anew, once a day", async () => {
  const dir = await mkdtemp(join(tmpdir(), "workstation-auth-test-"));
  try {
    let now = 1_000;
    const auth = await Auth.open({
      tokenPath: join(dir, "token"),
      sessionsPath: join(dir, "sessions.json"),
      log: silentLogger,
      now: () => now,
    });
    const made = await auth.redeem(auth.issueCode().code);
    assert.ok(made.ok);
    const session = () => auth.session(made.session);
    const renew = () => auth.renew(session() ?? assert.fail());
    assert.equal(await renew(), undefined);
    now += 20 * DAY;
    assert.equal(await renew(), now + 30 * DAY);
    assert.equal(await renew(), undefined);
    now += 20 * DAY;
    assert.ok(session());
    now += 10 * DAY;
    assert.equal(session(), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("asking Core", () => {
  let s: ScriptedCore;
  beforeAll(async () => {
    s = await scriptedCore();
  });
  afterAll(() => s.close());

  const nobody = client(() => ({ url: s.core.url, cookie: "" }));
  const ask = async () =>
    (await nobody<AskedSignIn>("POST", "/api/sign-in-asks")).body;
  const claim = async (secret: string) =>
    (
      await nobody<ClaimedSignIn>("POST", "/api/sign-in-asks/claim", {
        secret,
      })
    ).body;

  test("the owner's window shows the code, and its yes signs that browser in", async () => {
    assert.equal((await ask()).seen, false);
    const window = await EventStream.open(s.core.url, s.cookie);
    try {
      const asked = await ask();
      assert.equal(asked.seen, true);
      const told = await window.next("sign-ins", (event) =>
        event.asks.some((one) => one.code === asked.code),
      );
      assert.equal(JSON.stringify(told).includes(asked.secret), false);
      const { id } =
        told.asks.find((one) => one.code === asked.code) ?? assert.fail();
      assert.deepEqual(await claim(asked.secret), {
        state: "waiting",
        seen: true,
      });

      // Without a sign-in, and with one that gives no yes: neither can allow it.
      const allow = `/api/sign-in-asks/${id}/allow`;
      assert.equal((await nobody("POST", allow)).status, 401);
      for (const kind of ["command", undefined] as const) {
        const cookie = await signIn(s.core.url, s.core.home.token, kind);
        const other = client(() => ({ url: s.core.url, cookie }));
        assert.equal((await other("POST", allow)).status, 403);
        assert.equal(
          (await other("DELETE", `/api/sign-in-asks/${id}`)).status,
          403,
        );
        const line = await EventStream.open(s.core.url, cookie);
        const heard = await line.next("sign-ins", () => true);
        assert.deepEqual(heard.asks, []);
        await line.close();
      }
      assert.equal((await claim(asked.secret)).state, "waiting");

      assert.equal((await s.request("POST", allow)).status, 200);
      const given = await claim(asked.secret);
      assert.ok(given.state === "allowed");
      assert.equal((await claim(asked.secret)).state, "ended");
      const login = await fetch(`${s.core.url}/login?code=${given.login}`, {
        redirect: "manual",
      });
      const cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
      const signedIn = client(() => ({ url: s.core.url, cookie }));
      // The owner's yes was for it, so it does not wait for another.
      const { body } = await signedIn<Session>("GET", "/api/session");
      assert.equal(body.waits, undefined);
      const { entries } = (await s.request<RecordPage>("GET", "/api/record"))
        .body;
      assert.ok(
        entries.some(
          ({ kind, text }) =>
            kind === "yes" &&
            text.includes(`code ${asked.code}`) &&
            text.includes("Given in: "),
        ),
      );
    } finally {
      await window.close();
    }
  });

  test("another site's page cannot ask", async () => {
    const answer = await fetch(`${s.core.url}/api/sign-in-asks`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:9" },
    });
    assert.equal(answer.status, 403);
  });

  test("a cookie that got away does not keep itself alive", async () => {
    const cookie = await signIn(s.core.url, s.core.home.token);
    const page = client(() => ({ url: s.core.url, cookie }));
    await page("POST", "/api/session/page", { key: "k".repeat(64) });
    const stop = (headers: Record<string, string>) =>
      fetch(`${s.core.url}/api/conversations/1/stop`, {
        method: "POST",
        headers: { cookie, ...headers },
      });
    const until = async () =>
      (await page<Session>("GET", "/api/session")).body.expiresAt;
    const before = await until();
    assert.equal((await stop({})).status, 403);
    assert.equal(await until(), before);
    // The day is not over, so its own page changes nothing either.
    const own = await stop({ [PAGE_KEY]: "k".repeat(64) });
    assert.equal(own.headers.get("set-cookie"), null);
  });
});
