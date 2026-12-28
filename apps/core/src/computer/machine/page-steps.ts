// What an agent can do on a page, step by step, naming controls by the words on them: click, fill in, press a key. For
// the `browser` and `studio_screen` tools.
import { setTimeout as delay } from "node:timers/promises";
import { arr, obj, opt, str } from "../../models/engine/schema.ts";
import type { Page } from "./chromium.ts";

export type Step = {
  click?: string | undefined;
  fill?: string | undefined;
  text?: string | undefined;
  press?: string | undefined;
  scroll?: string | undefined;
};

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

/** How long a page gets to take in a step before the next. */
const SETTLE_MS = 250;

const KEYS: Record<string, { code: number; text?: string }> = {
  Enter: { code: 13, text: "\r" },
  Tab: { code: 9 },
  Escape: { code: 27 },
  Backspace: { code: 8 },
  Delete: { code: 46 },
  Home: { code: 36 },
  End: { code: 35 },
  PageUp: { code: 33 },
  PageDown: { code: 34 },
  ArrowLeft: { code: 37 },
  ArrowUp: { code: 38 },
  ArrowRight: { code: 39 },
  ArrowDown: { code: 40 },
};

/** Takes one step in the `areas` of the page (an expression for a list of elements); says why when it cannot. */
export async function take(
  page: Page,
  step: Step,
  areas = "[document.body]",
): Promise<string | undefined> {
  if (step.press !== undefined) {
    const key = KEYS[step.press];
    if (key === undefined)
      return `there is no key "${step.press}". There are: ${Object.keys(KEYS).join(", ")}`;
    const { code, text } = key;
    const event = {
      key: step.press,
      code: step.press,
      windowsVirtualKeyCode: code,
    };
    await page.send("Input.dispatchKeyEvent", {
      type: text === undefined ? "rawKeyDown" : "keyDown",
      ...event,
      ...(text === undefined ? {} : { text }),
    });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    await delay(SETTLE_MS);
    return undefined;
  }
  if (/^(up|down|top|bottom)$/.test(step.scroll ?? "")) {
    const to = {
      up: "scrollBy(0, -innerHeight * 0.8)",
      down: "scrollBy(0, innerHeight * 0.8)",
      top: "scrollTo(0, 0)",
      bottom: "scrollTo(0, document.documentElement.scrollHeight)",
    }[step.scroll as "up"];
    await page.apart(to);
    await delay(SETTLE_MS);
    return undefined;
  }
  const wanted = step.fill ?? step.click ?? step.scroll;
  if (wanted === undefined) return "a step needs click, fill, press or scroll";
  const fields = step.fill !== undefined;
  const find = `workstationPage.find(${areas}, ${JSON.stringify(wanted)}, ${fields}, ${JSON.stringify(step.text ?? "")})`;
  const found = await page.apart<
    | { x: number; y: number; unfocused?: true }
    | { there: readonly string[] }
    | { choices: readonly string[] }
    | { done: true }
    | { covered: string }
  >(find);
  if ("there" in found)
    return `there is no ${fields ? "field" : "control"} "${wanted}". There are: ${found.there.join(", ") || "none"}`;
  if ("covered" in found)
    return `"${wanted}" cannot be clicked: ${found.covered} is over it`;
  if ("choices" in found)
    return `"${wanted}" has no choice "${step.text ?? ""}". There are: ${found.choices.join(", ")}`;
  if ("x" in found && step.scroll === undefined) {
    if (found.unfocused) {
      await page.click(found.x, found.y);
      await page.apart(find);
    }
    if (!fields) await page.click(found.x, found.y);
    else if ((step.text ?? "") === "") await take(page, { press: "Backspace" });
    else await page.send("Input.insertText", { text: step.text });
  }
  await delay(SETTLE_MS);
  return undefined;
}

/** How long a press may go on changing the page while it is timed, and how long nothing changes before it is over. */
const TIMED_MS = 2_000;
const QUIET_MS = 300;

/** When the page first showed something after the last press, and when it was done, in words. */
async function timeOf(page: Page): Promise<string | undefined> {
  for (;;) {
    const seen = await page.apart<
      { ago: number; first?: number; last?: number } | undefined
    >("workstationPage.changed()");
    // It went to another control or nowhere: there was no press.
    if (seen === undefined) return undefined;
    const { ago, first, last = 0 } = seen;
    if (ago < TIMED_MS && (first === undefined || ago - last < QUIET_MS)) {
      await delay(50);
      continue;
    }
    if (first === undefined) return "nothing changed";
    const [from, to] = [Math.round(first), Math.round(last)];
    return `first change after ${from} ms${to - from < 20 ? "" : ago - last < QUIET_MS ? `, still changing after ${TIMED_MS / 1000} s` : `, last after ${to} ms`}`;
  }
}

/** Takes the steps in order; stops at the first that cannot be taken and says which. `times` gets how quick each press was. */
export async function takeAll(
  page: Page,
  all: readonly Step[],
  areas?: string,
  times?: string[],
): Promise<string | undefined> {
  for (const [index, step] of all.entries()) {
    const press =
      step.fill === undefined ? (step.press ?? step.click) : undefined;
    const timed = times !== undefined && press !== undefined;
    if (timed) await page.apart("workstationPage.watch()");
    const failed = await take(page, step, areas);
    if (failed !== undefined) return `Stopped at step ${index + 1}: ${failed}.`;
    const time = timed ? await timeOf(page) : undefined;
    if (time !== undefined) times?.push(`${press}: ${time}`);
  }
  if (all.length > 0) await page.settle(5_000);
  return undefined;
}
