import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { PassedLimit } from "./ErrorGroupRow.tsx";

test("a limit that is over says until when it was, where the provider told", () => {
  const shown = (text: string) =>
    renderToStaticMarkup(createElement(PassedLimit, { text }));
  assert.match(
    shown("You've hit your 5-hour limit · resets 10:50pm (Asia/Kolkata)"),
    /Paused by the account&#x27;s limit until 10:50pm</,
  );
  assert.match(shown("Limit reached."), /Paused by the account&#x27;s limit</);
});
