// What an agent can do on a page, step by step, naming controls by the words on them: click, fill in, press a key. For
// the `browser` and `studio_screen` tools.
import { setTimeout as delay } from "node:timers/promises";
import { arr, obj, opt, str } from "../engine/schema.ts";
import type { Page } from "./chromium.ts";

export type Step = {
  click?: string | undefined;
  fill?: string | undefined;
  text?: string | undefined;
  press?: string | undefined;
};

/** The steps as a tool's parameter. */
export const steps = (description: string) =>
  opt(
    arr(
      obj({
        click: opt(
          str({
            description:
              "The words on the control to click: its text, label or placeholder.",
          }),
        ),
        fill: opt(
          str({
            description:
              "The label or placeholder of the field to fill in, or the list to choose from.",
          }),
        ),
        text: opt(str({ description: "What to put in that field." })),
        press: opt(
          str({ description: "A key: Enter, Escape, Tab, PageDown…" }),
        ),
      }),
      { description, maxItems: 20 },
    ),
  );

/** How long a page gets to settle after each step. */
const SETTLE_MS = 700;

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

/** In the page: the names of a control, and those there are in the given areas. */
const NAMES = `const names = (item) => [item.getAttribute('aria-label'), item.getAttribute('placeholder'), item.getAttribute('title'), ...[...(item.labels ?? [])].map((label) => label.innerText), item.innerText, ['submit', 'button'].includes(item.type) ? item.value : '', item.querySelector?.('img')?.alt]
    .map((name) => (name ?? '').trim()).filter((name) => name !== '');
  const kinds = { fields: 'input, textarea, select, [contenteditable=true]', all: 'button, a, input, select, textarea, label, summary, video, audio, [role], [tabindex]' };
  const listed = (kind) => areas.flatMap((area) => [...area.querySelectorAll(kinds[kind])]).filter((item) => item.checkVisibility());`;

/** In the page: finds a control by its name, scrolls to it and says where it is; or names those there are. */
const find = (areas: string) => `((wanted, fields, text) => {
  const areas = ${areas};
  ${NAMES}
  const all = listed(fields ? 'fields' : 'all');
  const want = wanted.trim().toLowerCase();
  const found = all.find((item) => names(item).some((name) => name.toLowerCase() === want))
    ?? all.find((item) => names(item).some((name) => name.toLowerCase().includes(want)));
  if (found === undefined)
    return { there: [...new Set(all.map((item) => names(item)[0]).filter(Boolean))].slice(0, 40).map((name) => name.slice(0, 60)) };
  found.scrollIntoView({ block: 'center' });
  if (fields && found.tagName === 'SELECT') {
    const option = [...found.options].find((item) => item.label.trim().toLowerCase() === text.trim().toLowerCase());
    if (option === undefined) return { choices: [...found.options].slice(0, 40).map((item) => item.label.trim()) };
    found.value = option.value;
    found.dispatchEvent(new Event('input', { bubbles: true }));
    found.dispatchEvent(new Event('change', { bubbles: true }));
    return { done: true };
  }
  if (fields) { found.focus(); found.select?.(); }
  // A link that opens a tab of its own opens here instead: there is one page.
  found.closest('a')?.removeAttribute('target');
  const box = found.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
})`;

/** The names of the controls on the page, fields first, for an agent to choose from. */
export const controls = (
  page: Page,
): Promise<{ fields: string[]; buttons: string[] }> =>
  page.run(`(() => {
  const areas = [document.body];
  ${NAMES}
  const named = (items) => [...new Set(items.map((item) => names(item)[0]?.replace(/\\s+/g, ' ').slice(0, 60)).filter(Boolean))].slice(0, 40);
  const fields = listed('fields').filter((item) => !['submit', 'button', 'hidden'].includes(item.type));
  return { fields: named(fields), buttons: named(listed('all').filter((item) => item.matches('button, summary, [role=button], [role=tab], [role=menuitem], input[type=submit], input[type=button]'))) };
})()`);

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
  const wanted = step.fill ?? step.click;
  if (wanted === undefined) return "a step needs click, fill or press";
  const fields = step.fill !== undefined;
  const found = await page.run<
    | { x: number; y: number }
    | { there: readonly string[] }
    | { choices: readonly string[] }
    | { done: true }
  >(
    `${find(areas)}(${JSON.stringify(wanted)}, ${fields}, ${JSON.stringify(step.text ?? "")})`,
  );
  if ("there" in found)
    return `there is no ${fields ? "field" : "control"} "${wanted}". There are: ${found.there.join(", ") || "none"}`;
  if ("choices" in found)
    return `"${wanted}" has no choice "${step.text ?? ""}". There are: ${found.choices.join(", ")}`;
  if ("x" in found) {
    if (!fields) await page.click(found.x, found.y);
    else if ((step.text ?? "") === "") await take(page, { press: "Backspace" });
    else await page.send("Input.insertText", { text: step.text });
  }
  await delay(SETTLE_MS);
  return undefined;
}

/** Takes the steps in order; stops at the first that cannot be taken and says which. */
export async function takeAll(
  page: Page,
  all: readonly Step[],
  areas?: string,
): Promise<string | undefined> {
  for (const [index, step] of all.entries()) {
    const failed = await take(page, step, areas);
    if (failed !== undefined) return `Stopped at step ${index + 1}: ${failed}.`;
  }
  return undefined;
}
