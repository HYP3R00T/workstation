// The owner's yes: what gave it is kept with it, and it takes more than the owner token to give one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  QuestionInfo,
  RecordPage,
  Session,
} from "@workstation/protocol";
import { FOR_PROGRAMS } from "../http/owner-only.ts";
import { allItems, client, signIn, until } from "../testing/helpers.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";
import type { OwnClient } from "./auth.ts";

describe("the owner's yes", () => {
  let s: ScriptedCore;
  before(async () => {
    s = await scriptedCore();
  });
  after(() => s.close());

  const signedIn = async (kind?: OwnClient) => {
    const cookie = await signIn(s.core.url, s.core.home.token, kind);
    const request = client(() => ({ url: s.core.url, cookie }));
    const session = (await request<Session>("GET", "/api/session")).body;
    return { cookie, request, session };
  };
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
    // The owner's own message does it, and the answer says how it came.
    await said(s.request, passOn);
    assert.deepEqual((await questionOf(id, "resolved")).resolution?.by, {
      client: "message",
    });
  });
});
