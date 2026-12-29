import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PAGE_KEY, SESSION_COOKIE } from "@workstation/protocol/names";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import {
  Auth,
  LOGIN_CODE_TTL_MS,
  readCookie,
  sessionCookieName,
} from "./auth.ts";
import { RateLimit, RateLimits } from "./rate-limit.ts";

test("the rate limit allows a few attempts a minute", () => {
  let now = 0;
  const limit = new RateLimit(3, 60_000, () => now);
  assert.deepEqual(
    [limit.take(), limit.take(), limit.take(), limit.take()],
    [true, true, true, false],
  );
  now = 60_001;
  assert.equal(limit.take(), true);
});

test("one address that tries all the time leaves the others alone", () => {
  const limits = new RateLimits(() => new RateLimit(1, 60_000, () => 0));
  assert.deepEqual(
    [limits.take("a"), limits.take("a"), limits.take("b")],
    [true, false, true],
  );
  // It remembers so many at most, and forgets the one that was quiet longest.
  for (let n = 0; n < 255; n++) limits.take(`more ${n}`);
  limits.take("b");
  assert.equal(limits.take("b"), false);
  assert.equal(limits.take("a"), true);
});

test("login codes say why they fail, and sessions survive a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "workstation-auth-test-"));
  try {
    let now = 1_000;
    const paths = {
      tokenPath: join(dir, "token"),
      sessionsPath: join(dir, "sessions.json"),
      log: silentLogger,
      now: () => now,
    };
    const auth = await Auth.open(paths);
    assert.deepEqual(await auth.redeem("made-up"), {
      ok: false,
      reason: "invalid",
    });
    const late = auth.issueCode();
    now += LOGIN_CODE_TTL_MS + 1;
    assert.deepEqual(await auth.redeem(late.code), {
      ok: false,
      reason: "expired",
    });

    const { code } = auth.issueCode();
    const signedIn = await auth.redeem(code, "Test Browser");
    assert.equal(signedIn.ok, true);
    assert.deepEqual(await auth.redeem(code), { ok: false, reason: "used" });
    if (!signedIn.ok) return;
    assert.equal(auth.session(signedIn.session)?.client, "Test Browser");
    assert.equal(auth.isSession("made-up"), false);

    const reopened = await Auth.open(paths);
    assert.equal(reopened.isSession(signedIn.session), true);
    assert.deepEqual(
      reopened.list().map((session) => session.id),
      [signedIn.id],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a revoked session stops working, also after a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "workstation-auth-test-"));
  try {
    const paths = {
      tokenPath: join(dir, "token"),
      sessionsPath: join(dir, "sessions.json"),
      log: silentLogger,
    };
    const auth = await Auth.open(paths);
    const one = await auth.redeem(auth.issueCode().code, "one");
    const two = await auth.redeem(auth.issueCode().code, "two");
    assert.ok(one.ok && two.ok);
    if (!one.ok || !two.ok) return;
    assert.deepEqual(await auth.revoke(one.id), [one.id]);
    assert.deepEqual(await auth.revoke(one.id), []);
    assert.equal(auth.isSession(one.session), false);
    assert.equal(auth.isSession(two.session), true);
    const reopened = await Auth.open(paths);
    assert.equal(reopened.isSession(one.session), false);
    assert.equal(reopened.isSession(two.session), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("readCookie finds one cookie among several", () => {
  assert.equal(
    readCookie("a=1; workstation_session=xyz; b=2", "workstation_session"),
    "xyz",
  );
  assert.equal(readCookie("a=1", "workstation_session"), undefined);
});

test("each machine folder gets a session cookie name of its own", () => {
  const live = "/home/me/.workstation";
  assert.equal(sessionCookieName(live, live), SESSION_COOKIE);
  const dev = sessionCookieName("/home/me/.workstation-dev", live);
  assert.match(dev, /^workstation_session_[0-9a-f]{12}$/);
  assert.notEqual(dev, sessionCookieName("/tmp/other", live));
});

test("a stolen cookie reads, and changes nothing", async () => {
  const scripted = await scriptedCore();
  try {
    const { core, cookie, request } = scripted;
    const key = "k".repeat(64);
    const hold = (key: string) => request("POST", "/api/session/page", { key });
    assert.ok((await hold(key)).status < 300);
    // A page that went away before it heard the answer asks again.
    assert.ok((await hold(key)).status < 300);
    // What a server on another port gets when the person opens its page.
    const change = (key?: string) =>
      fetch(`${core.url}/api/sections`, {
        method: "POST",
        headers: {
          cookie,
          "content-type": "application/json",
          ...(key === undefined ? {} : { [PAGE_KEY]: key }),
        },
        body: JSON.stringify({ name: "Made by a thief" }),
      });
    assert.equal((await change()).status, 403);
    assert.equal((await change("guessed")).status, 403);
    assert.equal((await hold("t".repeat(64))).status, 409);
    assert.equal((await change("t".repeat(64))).status, 403);
    assert.notEqual((await change(key)).status, 403);
    assert.equal((await request("GET", "/api/session")).status, 200);
    // The key is on disk only as a hash, and still holds after a restart.
    const stored = await readFile(core.home.sessions, "utf8");
    assert.equal(stored.includes(key), false);
    assert.match(stored, /"page":/);
  } finally {
    await scripted.close();
  }
});
