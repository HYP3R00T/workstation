import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("user bubble has the same width constraints with and without edit actions", async () => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
  });
  try {
    const { UserMessage } = await vite.ssrLoadModule(
      "/src/features/chat/UserMessage.tsx",
    );
    for (const text of ["A short message", "long".repeat(500)]) {
      for (const action of [
        undefined,
        createElement("button", { type: "button" }, "Edit"),
      ]) {
        const html = renderToStaticMarkup(
          createElement(UserMessage, { text, action, note: "Sending…" }),
        );
        assert.match(
          html,
          /w-full max-w-\[85%\] min-w-0 items-center justify-end/,
        );
        assert.match(html, /data-slot="bubble"[^>]*max-w-full/);
        assert.match(html, /Sending…/);
        assert.ok(html.includes(text));
        assert.equal(html.includes(">Edit</button>"), action !== undefined);
      }
    }
  } finally {
    await vite.close();
  }
});
