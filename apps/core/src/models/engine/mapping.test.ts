// Each kind of stored entry as the item a client gets.
import assert from "node:assert/strict";
import { test } from "vitest";
import type { EntryRecord } from "./durable.ts";
import { toItem } from "./mapping.ts";

const entry = (kind: string, message?: object, data?: object) =>
  ({
    id: 7,
    kind,
    ...(message === undefined ? {} : { model: [message] }),
    ...(data === undefined ? {} : { data }),
  }) as unknown as EntryRecord;

const long = "x".repeat(100_000);

test("an answer keeps its blocks in order, and only a card's arguments go out whole", () => {
  const item = toItem(
    entry("pi.assistant", {
      role: "assistant",
      stopReason: "toolUse",
      provider: "somewhere",
      model: "small",
      usage: { totalTokens: 1200 },
      content: [
        { type: "thinking", thinking: "Hm." },
        { type: "text", text: "Here." },
        { type: "toolCall", id: "a", name: "bash", arguments: { long } },
      ],
    }),
  );
  assert.equal(item?.kind, "assistant");
  if (item?.kind !== "assistant") return;
  assert.deepEqual(
    item.blocks.map(({ type }) => type),
    ["thinking", "text", "toolCall"],
  );
  assert.ok(JSON.stringify(item).length < long.length);
  assert.equal(item.stopReason, "toolUse");
  assert.deepEqual(item.model, { provider: "somewhere", modelId: "small" });
  assert.partialDeepStrictEqual(item, { tokens: 1200 });
});

test("a tool's result comes without the remarks that are shown apart", () => {
  const message = {
    role: "toolResult",
    toolCallId: "a",
    toolName: "agent",
    isError: false,
    durationMs: 12,
    details: { conversationId: 3 },
    content: [{ type: "text", text: "Done.\n<harness>\nnote\n</harness>" }],
  };
  const remarks = { diagnostics: [{ code: "note", message: "note" }] };
  const item = toItem(entry("pi.tool-result", message, remarks));
  assert.equal(item?.kind, "toolResult");
  if (item?.kind !== "toolResult") return;
  assert.equal(item.output.text, "Done.");
  assert.equal(item.conversationId, 3);
  assert.equal(item.durationMs, 12);
  assert.equal(item.diagnostics?.length, 1);
});

test("what has no form of its own is a line that says what happened", () => {
  assert.equal(toItem(entry("pi.system")), undefined);
  const said = (kind: string, message?: object) => {
    const item = toItem(entry(kind, message));
    return item?.kind === "note" ? [item.text, item.detail?.text] : undefined;
  };
  assert.deepEqual(said("pi.compaction", { role: "user", content: "So far" }), [
    "Older messages were summarized.",
    "So far",
  ]);
  assert.deepEqual(said("pi.reset"), [
    "The conversation context was reset.",
    undefined,
  ]);
  // An answer that holds none.
  assert.deepEqual(said("pi.assistant"), [
    "Entry of kind pi.assistant.",
    undefined,
  ]);
});
