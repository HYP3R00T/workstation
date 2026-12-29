import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { get } from "node:http";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionList } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "./base/logging/logger.ts";
import { CoreAlreadyRunning } from "./base/storage/lock.ts";
import { type RunningCore, startCore } from "./core.ts";
import { longAnswer } from "./models/scripted/answers.ts";
import {
  allItems,
  assistantText,
  conversationUrl,
  EventStream,
  page,
  send,
  signIn,
  until,
} from "./testing/helpers.ts";

describe("Core", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-core-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 400,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    // The test tools are off by default; these tests call them.
    await fetch(`${core.url}/api/tools`, {
      method: "PUT",
      headers: {
        cookie,
        origin: core.url,
        "content-type": "application/json",
      },
      body: JSON.stringify({ tools: { stub_report: true } }),
    });
  });

  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("keeps its data owner-only", async () => {
    for (const path of [core.home.root, core.home.core, core.data.state]) {
      assert.equal((await stat(path)).mode & 0o777, 0o700, path);
    }
    for (const path of [
      core.home.token,
      core.home.discovery,
      core.data.durable,
    ]) {
      assert.equal((await stat(path)).mode & 0o777, 0o600, path);
    }
  });

  test("allows one Core per data folder", async () => {
    await assert.rejects(
      startCore({ scripted: true, home, port: 0, log: silentLogger }),
      CoreAlreadyRunning,
    );
  });

  test("ends by itself when it cannot start, with nothing left that keeps it", async () => {
    const other = await mkdtemp(join(tmpdir(), "workstation-core-test-"));
    try {
      const { port } = new URL(core.url);
      const run = spawnSync(
        process.execPath,
        [
          "--input-type=module-typescript",
          "-e",
          `import { startCore } from ${JSON.stringify(new URL("./core.ts", import.meta.url).href)};
           import { silentLogger as log } from ${JSON.stringify(new URL("./base/logging/logger.ts", import.meta.url).href)};
           await startCore({ scripted: true, home: ${JSON.stringify(other)}, port: ${port}, log }).catch(() => console.log("failed"));`,
        ],
        { encoding: "utf8", timeout: 30_000 },
      );
      assert.equal(run.stdout.trim(), "failed", run.stderr);
      assert.equal(run.status, 0, `${run.signal}`);
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  test("a start that fails lets go of all it opened, so that the next one works", async () => {
    const other = await mkdtemp(join(tmpdir(), "workstation-core-test-"));
    const options = { scripted: true, home: other, log: silentLogger };
    try {
      await assert.rejects(
        startCore({ ...options, port: Number(new URL(core.url).port) }),
        /Another program has port/,
      );
      const next = await startCore({ ...options, port: 0 });
      assert.equal((await stat(next.home.running)).isFile(), true);
      await next.close();
      await assert.rejects(stat(next.home.running));
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });

  test("refuses callers without a session, other hosts and other sites", async () => {
    assert.equal((await fetch(`${core.url}/api/workspace`)).status, 401);
    // fetch cannot set Host; a DNS-rebinding page would send its own name.
    const wrongHost = await new Promise<number | undefined>((resolve, reject) =>
      get(
        `${core.url}/api/workspace`,
        { headers: { cookie, host: "evil.example" } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      ).on("error", reject),
    );
    assert.equal(wrongHost, 421);
    const otherSite = await fetch(`${core.url}/api/projects`, {
      method: "POST",
      headers: {
        cookie,
        origin: "http://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ clientId: randomUUID(), text: "short hi" }),
    });
    assert.equal(otherSite.status, 403);
  });

  test("a login link works once", async () => {
    const link = core.loginLink();
    const first = await fetch(link, { redirect: "manual" });
    assert.equal(first.status, 303);
    const cookieHeader = first.headers.get("set-cookie") ?? "";
    assert.match(cookieHeader, /HttpOnly/);
    assert.match(cookieHeader, /SameSite=Strict/);
    const second = await fetch(link, { redirect: "manual" });
    assert.equal(second.status, 303);
    assert.equal(second.headers.get("location"), "/?login=used");
    assert.equal(second.headers.get("set-cookie"), null);
    const unknown = await fetch(`${core.url}/login?code=nope`, {
      redirect: "manual",
    });
    assert.equal(unknown.headers.get("location"), "/?login=invalid");
  });

  test("lists signed-in browsers, revokes one and cuts its stream", async () => {
    const other = await signIn(core.url, core.home.token);
    const listed = await fetch(`${core.url}/api/sessions`, {
      headers: { cookie },
    });
    const { sessions } = (await listed.json()) as SessionList;
    const mine = sessions.find((session) => session.current);
    const theirs = sessions.find((session) => !session.current);
    assert.ok(mine !== undefined && theirs !== undefined);

    const stream = await EventStream.open(core.url, other);
    await stream.next("snapshot");
    const revoked = await fetch(`${core.url}/api/sessions/${theirs?.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    assert.equal(revoked.status, 200);
    await stream.closed();
    const after = await fetch(`${core.url}/api/session`, {
      headers: { cookie: other },
    });
    assert.equal(after.status, 401);

    const out = await fetch(`${core.url}/api/logout`, {
      method: "POST",
      headers: { cookie: other },
    });
    assert.equal(out.status, 401);
    const still = await fetch(`${core.url}/api/session`, {
      headers: { cookie },
    });
    assert.equal(still.status, 200);
  });

  test("signing out ends the session and clears the cookie", async () => {
    const extra = await signIn(core.url, core.home.token);
    const out = await fetch(`${core.url}/api/logout`, {
      method: "POST",
      headers: { cookie: extra },
    });
    assert.equal(out.status, 200);
    assert.match(out.headers.get("set-cookie") ?? "", /Max-Age=0/);
    const after = await fetch(`${core.url}/api/session`, {
      headers: { cookie: extra },
    });
    assert.equal(after.status, 401);
  });

  test("a retried send with the same client ID runs once", async () => {
    const clientId = randomUUID();
    const first = await send(core.url, cookie, clientId, "short, sent twice");
    const second = await send(core.url, cookie, clientId, "short, sent twice");
    assert.equal(second.submissionId, first.submissionId);
    const items = await until(async () => {
      const latest = (await page(core.url, cookie)).items;
      const at = latest.findIndex(
        (item) => item.kind === "user" && item.clientId === clientId,
      );
      return at !== -1 && latest[at + 1]?.kind === "assistant"
        ? latest
        : undefined;
    });
    const copies = items.filter(
      (item) => item.kind === "user" && item.clientId === clientId,
    );
    assert.equal(copies.length, 1);
    const at = items.findIndex(
      (item) => item.kind === "user" && item.clientId === clientId,
    );
    const reply = items[at + 1];
    assert.ok(reply?.kind === "assistant");
    assert.ok(reply.workStartedAt !== undefined);
    assert.ok(reply.workFinishedAt !== undefined);
    assert.ok(reply.workFinishedAt >= reply.workStartedAt);
  });

  test("pages go back by entry number with no gaps or repeats", async () => {
    const sent = 20;
    const known = (await allItems(core.url, cookie, 100)).length;
    for (let index = 0; index < sent; index++) {
      await send(core.url, cookie, randomUUID(), `short message ${index}`);
    }
    await until(
      async () =>
        (await allItems(core.url, cookie, 100)).length === known + 2 * sent
          ? true
          : undefined,
      30_000,
      "all answers",
    );
    const latest = await page(core.url, cookie, "?limit=7");
    assert.equal(latest.items.length, 7);
    assert.notEqual(latest.before, undefined);
    const paged = await allItems(core.url, cookie, 7);
    const whole = await allItems(core.url, cookie, 100);
    assert.deepEqual(
      paged.map((item) => item.id),
      whole.map((item) => item.id),
    );
    const ids = paged.map((item) => item.id);
    assert.deepEqual(
      ids,
      [...new Set(ids)].sort((a, b) => a - b),
    );
    const users = paged.filter((item) => item.kind === "user");
    assert.ok(
      users.some((item) => item.text.text === `short message ${sent - 1}`),
    );
  });

  test("a client that connects mid-answer gets a snapshot, then the rest", async () => {
    const first = await EventStream.open(core.url, cookie);
    const prompt = "write a long answer for the snapshot test";
    await send(core.url, cookie, randomUUID(), prompt);
    await first.next("text", (event) => event.text.offset > 200);

    const late = await EventStream.open(core.url, cookie);
    const snapshot = await late.next("snapshot");
    assert.equal(late.events[0]?.type, "snapshot");
    assert.equal(snapshot.live.busy, true);
    assert.ok((snapshot.text?.text.length ?? 0) > 200);
    assert.ok(
      snapshot.page.items.some(
        (item) => item.kind === "user" && item.text.text === prompt,
      ),
    );

    const answer = await late.next(
      "items",
      (event) => event.items.some((item) => item.kind === "assistant"),
      30_000,
    );
    const text = assistantText(
      answer.items.find((item) => item.kind === "assistant"),
    );
    assert.equal(text, longAnswer(prompt));
    // The late client's partial text, built from the snapshot and the deltas, is a prefix of the answer.
    assert.ok(text.startsWith(late.answerText()));
    await first.close();
    await late.close();
  });

  test("stop ends the answer being written", async () => {
    const events = await EventStream.open(core.url, cookie);
    try {
      await send(core.url, cookie, randomUUID(), "write a long answer to stop");
      await events.next("text", (event) => event.text.offset > 50);
      const base = await conversationUrl(core.url, cookie);
      const stopped = await fetch(`${base}/stop`, {
        method: "POST",
        headers: { cookie, origin: core.url },
      });
      assert.equal(stopped.status, 200);
      await events.next("live", (event) => !event.live.busy, 10_000);
    } finally {
      await events.close();
    }
  });

  test("long tool output comes as a preview, and whole on request", async () => {
    await send(core.url, cookie, randomUUID(), "run the tool please");
    const result = await until(async () =>
      (await page(core.url, cookie)).items.find(
        (item) => item.kind === "toolResult",
      ),
    );
    assert.equal(result.kind, "toolResult");
    if (result.kind !== "toolResult") return;
    assert.equal(result.output.truncated, true);
    const base = await conversationUrl(core.url, cookie);
    const full = await fetch(`${base}/messages/${result.id}`, {
      headers: { cookie },
    });
    const whole = (await full.json()) as typeof result;
    assert.equal(whole.output.truncated, false);
    assert.equal(whole.output.text.length, result.output.length);
    assert.equal(whole.output.text.split("\n").filter(Boolean).length, 400);
  });
});

test("Workstation Dev never asks about a new sign-in", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-core-test-"));
  // A free port, as login links lead to the page's address, which is Core's own here.
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  const core = await startCore({
    ...{ scripted: true, home, port, log: silentLogger },
    webOrigin: `http://127.0.0.1:${port}`,
  });
  let window: EventStream | undefined;
  try {
    // Elsewhere a new one waits for the window that is open.
    window = await EventStream.open(
      core.url,
      await signIn(core.url, core.home.token),
    );
    const cookie = await signIn(core.url, core.home.token);
    const { sessions } = (await fetch(`${core.url}/api/sessions`, {
      headers: { cookie },
    }).then((answer) => answer.json())) as { sessions: { waits?: true }[] };
    assert.deepEqual(
      sessions.map(({ waits }) => waits),
      [undefined, undefined],
    );
  } finally {
    await window?.close();
    await core.close();
    await rm(home, { recursive: true, force: true });
  }
});
