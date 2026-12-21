import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Item,
  OWNER_MESSAGE,
  Provenance,
  provenance,
  QueuedMessage,
  trustOf,
} from "./index.ts";

test("trust follows the source: only the owner is trusted as the owner", () => {
  assert.equal(trustOf({ kind: "owner" }), "owner");
  assert.equal(trustOf({ kind: "agent", name: "owner" }), "peer");
  assert.equal(trustOf({ kind: "system" }), "system");
  assert.equal(trustOf({ kind: "schedule", id: "s1" }), "system");
  assert.deepEqual(
    provenance(
      { kind: "agent", name: "Athena", conversationId: 3 },
      "delegation",
    ),
    {
      source: { kind: "agent", name: "Athena", conversationId: 3 },
      trust: "peer",
      wake: "delegation",
    },
  );
  assert.deepEqual(OWNER_MESSAGE, {
    source: { kind: "owner" },
    trust: "owner",
    wake: "owner_message",
  });
});

test("Provenance refuses unknown senders, trusts and wake reasons", () => {
  assert.equal(Provenance.safeParse(OWNER_MESSAGE).success, true);
  for (const bad of [
    { ...OWNER_MESSAGE, trust: "admin" },
    { ...OWNER_MESSAGE, wake: "because" },
    { ...OWNER_MESSAGE, source: { kind: "god" } },
    {
      source: { kind: "agent", conversationId: -1 },
      trust: "peer",
      wake: "delegation",
    },
  ])
    assert.equal(Provenance.safeParse(bad).success, false);
});

test("a user item carries its provenance, and one stored before it still parses", () => {
  const from = provenance({ kind: "agent", name: "Athena" }, "delegation");
  const text = { text: "hi", truncated: false, length: 2 };
  const tagged = Item.parse({ kind: "user", id: 4, text, from });
  assert.equal(tagged.kind === "user" ? tagged.from?.trust : undefined, "peer");
  const old = Item.parse({ kind: "user", id: 5, text });
  assert.equal(old.kind === "user" ? old.from : "x", undefined);
  const queued = QueuedMessage.parse({ submissionId: 1, text: "hi", from });
  assert.equal(queued.from?.wake, "delegation");
});

test("provenance carries an optional handoff, follow-up and owner-request quote", () => {
  const from = {
    ...provenance({ kind: "agent", name: "Athena" }, "delegation"),
    handoff: "h-2",
    relatesTo: "h-1",
    reference: { conversationId: 1, entryId: 7, text: "fix it" },
  };
  assert.deepEqual(Provenance.parse(from), from);
  assert.equal(
    Provenance.safeParse({
      ...from,
      reference: { conversationId: 1, text: "x" },
    }).success,
    false,
  );
});
