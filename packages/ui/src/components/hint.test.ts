import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { Popover, PopoverTrigger } from "../ui/popover.tsx";
import { Hint } from "./Hint.tsx";

const button = createElement("button", { type: "button", className: "own" });

test("a hint that is a popover's trigger gives its element what opens the popover", () => {
  for (const label of ["Icon and colour", ""]) {
    const html = renderToStaticMarkup(
      createElement(
        Popover,
        null,
        createElement(
          PopoverTrigger,
          { render: createElement(Hint, { label, render: button }) },
          "Open",
        ),
      ),
    );
    // The click goes the same way as these attributes, and markup cannot show it.
    assert.match(html, /^<button[^>]*aria-haspopup="dialog"/);
    assert.match(html, /^<button[^>]*aria-expanded="false"/);
    assert.match(html, /^<button[^>]*class="own"/);
    assert.match(html, />Open<\/button>$/);
  }
});
