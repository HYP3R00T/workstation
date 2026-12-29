// An agent goes on from its own note: the run does not end, the note is its words and not the owner's, and the owner's
// request still counts.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ConversationInfo, Item } from "@workstation/protocol";
import { test } from "vitest";
import { allItems, signIn, until } from "../../../testing/helpers.ts";
import { scriptedCore } from "../../../testing/scripted-core.ts";

test("start_afresh goes on from the note, with the owner's request beside it", async () => {
  const s = await scriptedCore();
  try {
    const { id } = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    const cookie = await signIn(s.core.url, s.core.home.token);
    const asked = `call the tool start_afresh ${JSON.stringify({ note: "show the envelope: the port is 81" })}`;
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: asked,
    });
    const items = await until(
      async () => {
        const all = await allItems(s.core.url, cookie, 50, id);
        return all.at(-1)?.kind === "assistant" &&
          all.some((item) => item.kind === "note")
          ? all
          : undefined;
      },
      15_000,
      "the answer after the note",
    );
    const note = items.find(
      (item): item is Extract<Item, { kind: "note" }> => item.kind === "note",
    );
    assert.equal(note?.entryKind, "pi.reset");
    assert.match(note?.text ?? "", /The agent started afresh/);
    assert.equal(note?.detail?.text, "show the envelope: the port is 81");
    // What the model got: its note as an agent's words, then Core's quote of the owner's.
    const last = JSON.stringify(items.at(-1));
    assert.match(last, /message from=\\+"agent\\+"/);
    assert.match(last, /trust=\\+"peer\\+"/);
    assert.match(last, /owner-request-reference/);
    // One run: the message was answered once, after the note.
    assert.equal(items.filter((item) => item.kind === "user").length, 1);
  } finally {
    await s.close();
  }
});
