// The owner's yes: what gave it is kept with it, and it takes more than the owner token to give one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  QuestionInfo,
  RecordPage,
  Session,
} from "@workstation/protocol";
import { client, signIn, until } from "../testing/helpers.ts";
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
});
