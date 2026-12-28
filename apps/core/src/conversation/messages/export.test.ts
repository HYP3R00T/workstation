// A conversation taken out as a document: what was said and shown is there, secrets and tool output are not.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type {
  ConversationInfo,
  ExportedConversation,
  Item,
  Page,
} from "@workstation/protocol";
import { test } from "vitest";
import { redactKeys } from "../../base/logging/redact.ts";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { conversationMarkdown } from "./export.ts";

const text = (value: string) => ({ text: value, truncated: false });

test("messages, answers, cards and questions become one document", () => {
  const items = [
    { kind: "user", id: 1, text: text("Compare them"), images: 1 },
    {
      kind: "assistant",
      id: 2,
      stopReason: "toolUse",
      blocks: [
        { type: "thinking", text: text("hidden thought") },
        { type: "text", text: text("Here:") },
        {
          type: "toolCall",
          callId: "a",
          name: "show_card",
          arguments: text(
            '{"kind":"table","title":"Sizes","columns":["Name","Size"],"rows":[["a|b",3]]}',
          ),
        },
        {
          type: "toolCall",
          callId: "b",
          name: "bash",
          arguments: text('{"command":"ls"}'),
        },
      ],
    },
    {
      kind: "toolResult",
      id: 3,
      callId: "b",
      name: "bash",
      isError: false,
      output: text("long output"),
    },
  ] as Item[];
  assert.equal(
    conversationMarkdown("Sizes", "Agent", items),
    `# Sizes

## You

Compare them

![Picture](picture:1/0)

## Agent

Here:

**Sizes**

| Name | Size |
| --- | --- |
| a\\|b | 3 |

*Used bash*
`,
  );
});

test("keys go by their shape, code and long ids stay", () => {
  const key = `ghp_${"a1".repeat(18)}`;
  assert.equal(redactKeys(`It is ${key}.`), "It is [hidden].");
  assert.equal(redactKeys("password: hunter2abc"), "password: [hidden]");
  for (const kept of [
    "const token = readToken();",
    "commit 1b7bcb0f4f5a1b7bcb0f4f5a1b7bcb0f4f5a1b7b",
    "The password is wrong.",
  ])
    assert.equal(redactKeys(kept), kept);
});

test("a saved secret's value is not in the document", async () => {
  const s = await scriptedCore();
  try {
    const value = "plum tart 77";
    await s.request("PUT", "/api/secrets/RECIPE", { value });
    const { id } = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {
        title: "Tart",
        message: { clientId: randomUUID(), text: `reply with: Use ${value}.` },
      })
    ).body;
    await until(async () =>
      (
        await s.request<Page>("GET", `/api/conversations/${id}/messages`)
      ).body.items.some((item) => item.kind === "assistant")
        ? true
        : undefined,
    );
    const made = (
      await s.request<ExportedConversation>(
        "GET",
        `/api/conversations/${id}/export`,
      )
    ).body;
    assert.equal(made.name, "Tart");
    assert.match(made.markdown, /## Agent\n\nUse \[secret RECIPE\]\./);
    assert.doesNotMatch(made.markdown, /plum tart/);
  } finally {
    await s.close();
  }
});
