// The owner's yes: what gave it is kept with it, and it takes more than the owner token to give one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  QuestionInfo,
  RecordPage,
  Session,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { FOR_PROGRAMS } from "../http/owner-only.ts";
import { type Api, type Call, routeList } from "../http/router.ts";
import { machineRoutes } from "../http/routes/machine.ts";
import { RunRecord } from "../storage/run-record.ts";
import {
  allItems,
  client,
  EventStream,
  signIn,
  until,
} from "../testing/helpers.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";
import type { OwnClient } from "./auth.ts";

test("the Update button is a yes: it needs one who may, and is written down with what gave it", async () => {
  const { routes, on } = routeList();
  let ran = 0;
  const record = new RunRecord();
  machineRoutes({
    on,
    options: {
      conversation: { env: { record } },
      updates: {
        state: async () => ({ latest: "abc1234" }),
        run: async () => ++ran,
      },
    },
  } as unknown as Api);
  const press = async (session: object, waits: boolean) =>
    routes
      .find((route) => route.name === "POST /api/about/update")
      ?.handle({ session, waits } as unknown as Call);
  const of = { id: "s1", createdAt: 0 };
  await assert.rejects(press({ ...of, kind: "command" }, true), /Only you can/);
  await assert.rejects(press({ ...of, preview: {} }, false), /Only the owner/);
  assert.equal(ran, 0);
  await press({ ...of, kind: "desktop" }, false);
  assert.equal(ran, 1);
  assert.match(
    record.find({}).entries[0]?.text ?? "",
    /^Update Workstation to abc1234\nGiven in: desktop app, signed in .*\(s1\)$/,
  );
  record.close();
});

describe("the owner's yes", () => {
  let s: ScriptedCore;
  beforeAll(async () => {
    s = await scriptedCore();
  });
  afterAll(() => s.close());

  const signedIn = async (kind?: OwnClient) => {
    const cookie = await signIn(s.core.url, s.core.home.token, kind);
    const request = client(() => ({ url: s.core.url, cookie }));
    const session = (await request<Session>("GET", "/api/session")).body;
    return { cookie, request, session };
  };
  const mine = async () =>
    (await s.request<Session>("GET", "/api/session")).body;
  const questionOf = (id: number, state: QuestionInfo["state"]) =>
    until(
      async () =>
        (await s.workspace()).questions?.find(
          (item) => item.conversationId === id && item.state === state,
        ),
      30_000,
      `a ${state} question`,
    );
  /** An agent asks yes or no in a conversation of its own. */
  const asked = async () => {
    const { id } = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "ask me confirm",
    });
    return { id, callId: (await questionOf(id, "pending")).callId };
  };
  const toolResults = async (id: number) =>
    (await allItems(s.core.url, s.cookie, 100, id)).filter(
      (item) => item.kind === "toolResult",
    );
  const yes = (callId: string) => ({
    callId,
    answer: { outcome: "answered", value: true },
  });

  test("an answer keeps what gave it, with its sign-in and never the secret of that", async () => {
    const app = await signedIn("desktop");
    const { id, callId } = await asked();
    const { status } = await app.request(
      "POST",
      `/api/conversations/${id}/answer`,
      yes(callId),
    );
    assert.equal(status, 200);
    assert.deepEqual((await questionOf(id, "resolved")).resolution?.by, {
      client: "desktop",
      session: app.session.id,
      signedInAt: app.session.createdAt,
    });
    const { entries } = (await s.request<RecordPage>("GET", "/api/record"))
      .body;
    const line = entries.find(
      (entry) => entry.kind === "yes" && entry.conversationId === id,
    );
    assert.match(
      line?.text ?? "",
      new RegExp(
        `\nGiven in: desktop app, signed in \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d \\(${app.session.id}\\)$`,
      ),
    );
    const secret = app.cookie.split("=")[1] ?? "?";
    const token = (await readFile(s.core.home.token, "utf8")).trim();
    const kept = JSON.stringify([entries, await s.workspace()]);
    assert.equal(kept.includes(secret) || kept.includes(token), false);
  });

  test("the owner token alone gives no yes, on any route", async () => {
    const program = await signedIn("command");
    const { id, callId } = await asked();
    const refused = await program.request<{ error: string }>(
      "POST",
      `/api/conversations/${id}/answer`,
      yes(callId),
    );
    assert.equal(refused.status, 403);
    assert.match(refused.body.error, /^Only you can do this/);
    assert.equal((await questionOf(id, "pending")).callId, callId);
    // As a bearer it opens nothing but a sign-in.
    const token = (await readFile(s.core.home.token, "utf8")).trim();
    const bearer = await fetch(`${s.core.url}/api/conversations/${id}/answer`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(yes(callId)),
    });
    assert.equal(bearer.status, 401);
    // Every change there is, so also one made later.
    const routes: string[] = [];
    const folder = join(import.meta.dirname, "../http/routes");
    for (const file of await readdir(folder)) {
      const code = await readFile(join(folder, file), "utf8");
      for (const [, method, path] of code.matchAll(
        /\bon\(\s*"(POST|PUT|PATCH|DELETE)",\s*"([^"]+)"/g,
      ))
        routes.push(`${method} ${path}`);
    }
    for (const known of [
      "PUT /api/studios/:id",
      "PUT /api/tools/allow",
      "PUT /api/hooks/switch",
      "PUT /api/widgets/:name/refresh",
      "PATCH /api/computers/:id",
      "PATCH /api/preferences",
      "POST /api/about/update",
      "POST /api/backups/restore",
      "POST /api/logins/:id/answer",
      "POST /api/spending/go-on",
      "PUT /api/secrets/:name",
      "POST /api/terminals",
    ])
      assert.ok(routes.includes(known), known);
    for (const route of [...FOR_PROGRAMS, ...routes]) {
      assert.ok(routes.includes(route), `${route} is no route`);
      if (FOR_PROGRAMS.has(route)) continue;
      const [method = "", path = ""] = route.split(" ");
      const { status, body } = await program.request<{ error?: string }>(
        method,
        path.replace(/:\w+/g, "1"),
        {},
      );
      assert.equal(status, 403, `${route}: ${JSON.stringify(body)}`);
    }
  });

  test("a new sign-in waits for the window that is open, also after a restart", async () => {
    // Nobody to ask: the first one's window is closed, as after a login link on a computer where nothing is open.
    const early = await signedIn();
    const first = await asked();
    const url = (id: number) => `/api/conversations/${id}/answer`;
    assert.equal(
      (await early.request("POST", url(first.id), yes(first.callId))).status,
      200,
    );
    const window = await EventStream.open(s.core.url, s.cookie);
    try {
      const made = await signedIn("desktop");
      const second = await asked();
      for (const one of [early, made]) {
        const refused = await one.request<{ error: string }>(
          "POST",
          url(second.id),
          yes(second.callId),
        );
        assert.equal(refused.status, 403);
        assert.match(refused.body.error, /^This sign-in is new/);
        // Nor does it allow itself, or send away the one that could.
        for (const [method, path] of [
          ["POST", `/api/sessions/${one.session.id}/allow`],
          ["DELETE", `/api/sessions/${(await mine()).id}`],
        ] as const)
          assert.equal((await one.request(method, path)).status, 403);
      }
      // The open window is told, and what it allows may answer.
      const told = await window.next("sign-ins", (event) =>
        event.waiting.some((one) => one.id === made.session.id),
      );
      assert.ok(told.waiting.every((one) => one.waits === true));
      const stored = JSON.parse(await readFile(s.core.home.sessions, "utf8"));
      const kept = Object.values(stored) as { id: string; waits?: true }[];
      assert.equal(kept.find((one) => one.id === made.session.id)?.waits, true);
      await s.request("POST", `/api/sessions/${made.session.id}/allow`);
      assert.equal(
        (await made.request("POST", url(second.id), yes(second.callId))).status,
        200,
      );
    } finally {
      await window.close();
    }
  });

  test("a program answers once the owner lets it, and asks for that only while it is there", async () => {
    const window = await EventStream.open(s.core.url, s.cookie);
    const chat = await signedIn("command");
    const line = await EventStream.open(s.core.url, chat.cookie);
    try {
      const named = (waiting: readonly Session[]) =>
        waiting.some((one) => one.id === chat.session.id);
      const from = window.events.length;
      await chat.request("POST", "/api/session/ask");
      const told = await window.next(
        "sign-ins",
        (event) => named(event.waiting),
        5_000,
        from,
      );
      assert.equal(
        told.waiting.find((one) => one.id === chat.session.id)?.program,
        true,
      );
      const { id, callId } = await asked();
      await line.close();
      await window.next(
        "sign-ins",
        (event) => !named(event.waiting),
        5_000,
        window.events.indexOf(told) + 1,
      );
      await s.request("POST", `/api/sessions/${chat.session.id}/allow`);
      const { status } = await chat.request(
        "POST",
        `/api/conversations/${id}/answer`,
        yes(callId),
      );
      assert.equal(status, 200);
      assert.equal(
        (await questionOf(id, "resolved")).resolution?.by?.client,
        "terminal",
      );
    } finally {
      await window.close();
    }
  });

  test("what a program writes asks for work, and is no yes", async () => {
    const program = await signedIn("command");
    const { coordinator } = await s.workspace();
    const { id, callId } = await asked();
    const key = (await questionOf(id, "pending")).key;
    const said = async (by: typeof program.request, text: string) => {
      const before = (await toolResults(coordinator)).length;
      const sent = await by(
        "POST",
        `/api/conversations/${coordinator}/messages`,
        { clientId: randomUUID(), text, confirmed: true },
      );
      assert.equal(sent.status, 200);
      return until(
        async () => (await toolResults(coordinator))[before],
        30_000,
        "a result",
      );
    };
    const passOn = `admin admin_questions ${JSON.stringify({ action: "answer", key, value: "yes" })}`;
    const no = await said(program.request, passOn);
    assert.match(no.output.text, /Only the owner's own current message/);
    assert.equal((await questionOf(id, "pending")).callId, callId);
    const mail = (await allItems(s.core.url, s.cookie, 100, coordinator)).find(
      (item) => item.kind === "user",
    );
    assert.ok(mail?.kind === "user");
    assert.deepEqual(mail.from?.source, { kind: "owner", via: "program" });
    assert.deepEqual(mail.from?.by, {
      client: "terminal",
      session: program.session.id,
      signedInAt: program.session.createdAt,
    });
    // An answer on an agent's card is one, also as a message.
    const chosen = await program.request(
      "POST",
      `/api/conversations/${coordinator}/messages`,
      {
        clientId: randomUUID(),
        text: "Which? a",
        card: { callId: "x", title: "Which?", chosen: ["a"] },
      },
    );
    assert.equal(chosen.status, 403);
    // The owner's own message does it, and the answer says how it came.
    await said(s.request, passOn);
    const me = await mine();
    assert.deepEqual((await questionOf(id, "resolved")).resolution?.by, {
      client: "message",
      session: me.id,
      signedInAt: me.createdAt,
    });
  });
});
