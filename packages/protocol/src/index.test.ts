import assert from "node:assert/strict";
import { test } from "node:test";
import { PageQuery, SendMessage, ServerEvent } from "./index.ts";

test("SendMessage needs a UUID client ID and some text", () => {
  const clientId = "0193a4c2-7b1e-7c3a-9f00-2a1b3c4d5e6f";
  assert.deepEqual(SendMessage.parse({ clientId, text: " hi " }), {
    clientId,
    text: "hi",
  });
  assert.equal(
    SendMessage.safeParse({ clientId: "not-a-uuid", text: "hi" }).success,
    false,
  );
  assert.equal(SendMessage.safeParse({ clientId, text: "   " }).success, false);
});

test("PageQuery reads numbers from the query string and defaults the limit", () => {
  assert.deepEqual(PageQuery.parse({ before: "42" }), {
    before: 42,
    limit: 30,
  });
  assert.equal(PageQuery.safeParse({ limit: "1000" }).success, false);
  assert.equal(PageQuery.safeParse({ before: "-1" }).success, false);
});

test("ServerEvent tells events apart by type", () => {
  const event = ServerEvent.parse({
    type: "text",
    text: { generation: "9:1", offset: 0, text: "Hel" },
  });
  assert.equal(event.type, "text");
  assert.equal(ServerEvent.safeParse({ type: "nope" }).success, false);
});
