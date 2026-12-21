import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  Auth,
  LOGIN_CODE_TTL_MS,
  RateLimit,
  readCookie,
  SESSION_COOKIE,
  sessionCookieName,
} from "./auth.ts";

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

test("login codes say why they fail, and sessions survive a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "workstation-auth-test-"));
  try {
    let now = 1_000;
    const paths = {
      tokenPath: join(dir, "token"),
      sessionsPath: join(dir, "sessions.json"),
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
    };
    const auth = await Auth.open(paths);
    const one = await auth.redeem(auth.issueCode().code, "one");
    const two = await auth.redeem(auth.issueCode().code, "two");
    assert.ok(one.ok && two.ok);
    if (!one.ok || !two.ok) return;
    assert.equal(await auth.revoke(one.id), true);
    assert.equal(await auth.revoke(one.id), false);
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
  const preview = sessionCookieName("/home/me/.workstation-preview", live);
  assert.match(preview, /^workstation_session_[0-9a-f]{12}$/);
  assert.notEqual(preview, sessionCookieName("/tmp/other", live));
});
