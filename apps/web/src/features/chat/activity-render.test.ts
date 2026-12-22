import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("handoff text and attribution render visibly, including follow-ups", async () => {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
  });
  try {
    const { ActivityMessage } = await vite.ssrLoadModule(
      "/src/features/chat/ActivityMessage.tsx",
    );
    for (const relatesTo of [undefined, "first"]) {
      const html = renderToStaticMarkup(
        createElement(ActivityMessage, {
          text: "Actual instruction",
          visible: true,
          from: {
            source: { kind: "agent", name: "Athena" },
            trust: "peer",
            wake: "delegation",
            handoff: "next",
            relatesTo,
            reference: { conversationId: 1, entryId: 2, text: "Owner's words" },
          },
        }),
      );
      assert.match(html, /Delegated by Athena/);
      assert.match(html, /Actual instruction/);
      assert.match(html, /data-slot="bubble" data-variant="muted"/);
      assert.match(html, /max-w-\[85%\]/);
      assert.match(html, /The owner&#x27;s original request/);
      assert.equal(html.includes("follow-up"), relatesTo !== undefined);
      assert.equal((html.match(/Actual instruction/g) ?? []).length, 1);
    }
  } finally {
    await vite.close();
  }
});
