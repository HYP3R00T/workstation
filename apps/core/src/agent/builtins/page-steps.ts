// What an agent can do on a page (computer/machine/page-steps.ts), as a parameter of `browser` and `studio_screen`.
import { arr, obj, opt, str } from "../../models/engine/schema.ts";

/** The steps as a tool's parameter. */
export const steps = (description: string) =>
  opt(
    arr(
      obj({
        click: opt(
          str({
            description: "The control to click: its ref, or its words.",
          }),
        ),
        fill: opt(
          str({
            description:
              "The field to fill in, or the list to choose from: its ref, or its label.",
          }),
        ),
        text: opt(str({ description: "What to put in that field." })),
        press: opt(
          str({ description: "A key: Enter, Escape, Tab, PageDown…" }),
        ),
        scroll: opt(
          str({
            description: "up, down, top, bottom, or the control to scroll to.",
          }),
        ),
      }),
      { description, maxItems: 20 },
    ),
  );
