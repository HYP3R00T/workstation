// The `studio_screen` tool: opens a studio's screen in a headless browser of its own, does a few things in it, and
// gives the agent a picture, the words on it and the errors the page logged. The browser signs in to Core with a
// session that ends with the look, and one look runs at a time.
import { setTimeout as delay } from "node:timers/promises";
import {
  defineTool,
  type ToolExecutionResult,
  type ToolRegistration,
} from "../../engine/durable.ts";
import { arr, obj, opt, str } from "../../engine/schema.ts";
import { type Page, withPage } from "../../machine/chromium.ts";
import type { StudioHost } from "../../studios/host.ts";

export const SCREEN_TOOL = "studio_screen";

/** A sign-in to the web app for one look. */
export type Visit = {
  url: string;
  cookie: { name: string; value: string };
  /** Ends the session. */
  leave: () => Promise<unknown>;
};

type Step = {
  click?: string | undefined;
  fill?: string | undefined;
  text?: string | undefined;
};

const SIZE = { width: 1280, height: 800 };
const LOOK_MS = 60_000;
/** How long the app and the screen may take to show. */
const LOAD_MS = 20_000;
/** How long a screen gets to settle, after it opens and after each step. */
const SETTLE_MS = 700;
const MOST_WORDS = 3_000;
const MOST_ERRORS = 10;

const SCREEN = "document.querySelector('[data-studio-screen]')";

/** Shown in its place when the studio has no such screen, or its screens failed to load. */
const MISSING = "document.querySelector('[data-studio-missing]')";

const SETUP = "document.querySelector('[data-onboarding-body]')";

/**
 * In the page: finds a control by its name, scrolls to it and says where it is; or names those there are. It looks in
 * the studio's screen and in the dialogs and menus opened over the page, never in the app around it.
 */
const FIND = `(wanted, fields) => {
  const areas = [${SCREEN}, ...[...document.body.children].filter((item) => item.id !== 'root')].filter(Boolean);
  const kinds = fields ? 'input, textarea, [contenteditable=true]' : 'button, a, input, select, textarea, label, summary, video, audio, [role], [tabindex]';
  const names = (item) => [item.getAttribute('aria-label'), item.getAttribute('placeholder'), item.getAttribute('title'), ...[...(item.labels ?? [])].map((label) => label.innerText), item.innerText]
    .map((name) => (name ?? '').trim()).filter((name) => name !== '');
  const all = areas.flatMap((area) => [...area.querySelectorAll(kinds)]).filter((item) => item.checkVisibility());
  const want = wanted.trim().toLowerCase();
  const found = all.find((item) => names(item).some((name) => name.toLowerCase() === want))
    ?? all.find((item) => names(item).some((name) => name.toLowerCase().includes(want)));
  if (found === undefined)
    return { there: [...new Set(all.map((item) => names(item)[0]).filter(Boolean))].slice(0, 40).map((name) => name.slice(0, 60)) };
  found.scrollIntoView({ block: 'center' });
  if (fields) { found.focus(); found.select?.(); }
  const box = found.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}`;

async function take(page: Page, step: Step): Promise<string | undefined> {
  const wanted = step.fill ?? step.click;
  if (wanted === undefined) return "a step needs click or fill";
  const fields = step.fill !== undefined;
  const found = await page.run<
    { x: number; y: number } | { there: readonly string[] }
  >(`(${FIND})(${JSON.stringify(wanted)}, ${fields})`);
  if ("there" in found)
    return `there is no ${fields ? "field" : "control"} "${wanted}". There are: ${found.there.join(", ") || "none"}`;
  if (fields) await page.send("Input.insertText", { text: step.text ?? "" });
  else await page.click(found.x, found.y);
  await delay(SETTLE_MS);
  return undefined;
}

/** What one look at a screen gives: its words, the errors, the picture, and what went wrong on the way. */
async function look(
  page: Page,
  visit: Visit,
  address: string,
  steps: readonly Step[],
): Promise<{ notes: string[]; words: string; picture: string }> {
  await page.send("Network.setCookie", {
    ...visit.cookie,
    url: visit.url,
    httpOnly: true,
    sameSite: "Strict",
  });
  await page.open(`${visit.url}/${address}`);
  const notes: string[] = [];
  await page.until(`!!(${SCREEN} ?? ${MISSING} ?? ${SETUP})`, LOAD_MS);
  if (await page.run<boolean>(`!!${SETUP}`))
    notes.push(
      "Workstation's first-run setup covers the page: the person has to finish or skip it.",
    );
  else if (await page.run<boolean>(`!!${SCREEN}`)) {
    await delay(SETTLE_MS);
    for (const [index, step] of steps.entries()) {
      const failed = await take(page, step);
      if (failed === undefined) continue;
      notes.push(`Stopped at step ${index + 1}: ${failed}.`);
      break;
    }
  } else
    notes.push(
      "The screen did not open. Either the studio has no screen of that id, or its screens failed to load.",
    );
  const words = await page.run<string>(
    `(${SCREEN} ?? document.querySelector('main') ?? document.body).innerText.trim()`,
  );
  return { notes, words, picture: await page.picture() };
}

/** Looks one after another: a browser takes a few hundred megabytes. */
let turn: Promise<unknown> = Promise.resolve();

export function screenTool(core: {
  host: StudioHost | undefined;
  visit: (() => Promise<Visit>) | undefined;
}): ToolRegistration {
  const refusal = (value: string): ToolExecutionResult<never> => ({
    output: [{ type: "text" as const, text: value }],
    isError: true as const,
  });
  return defineTool({
    name: SCREEN_TOOL,
    deferred: true,
    description:
      "Look at a studio's screen as the person sees it: opens it in a separate browser, does the steps you give, and returns a picture, the words on it and the errors the page logged. Use it after you change a studio's screens, and to try its main actions. The steps act on the studio's real data. The studio must be on.",
    parameters: obj({
      id: str({ description: "The studio's id." }),
      screen: opt(
        str({
          description:
            "The screen's id, as its code adds it. The first one if absent.",
        }),
      ),
      steps: opt(
        arr(
          obj({
            click: opt(
              str({
                description:
                  "Click the control with this name: its label, its words or its placeholder.",
              }),
            ),
            fill: opt(
              str({
                description:
                  "Put text in the field with this name, in place of what is there.",
              }),
            ),
            text: opt(str({ description: "With fill: the text." })),
          }),
          {
            description: "What to do before the picture, in order.",
            maxItems: 20,
          },
        ),
      ),
    }),
    replay: "unsafe",
    execute: async (args, _api, context) => {
      const { host, visit } = core;
      if (host === undefined) return refusal("Studios are not running.");
      if (visit === undefined)
        return refusal(
          "This Workstation runs without its web app, so there is no screen to look at.",
        );
      const run = turn.then(async () => {
        const studio = host.get(args.id.trim());
        if (!studio.enabled)
          return refusal(`${studio.name} is off: switch it on first.`);
        if (studio.webVersion === undefined)
          return refusal(
            studio.error ?? `${studio.name} has no screens to look at.`,
          );
        const signedIn = await visit();
        try {
          // The app's own files: what they do wrong, and their lines in a stack, are not the studio's.
          const app = `${signedIn.url}/assets/`;
          const address = `#/studios/${studio.id}/${encodeURIComponent(args.screen ?? "")}`;
          const { notes, words, picture, errors } = await withPage(
            { ...SIZE, timeoutMs: LOOK_MS, signal: context.abortSignal },
            async (page) => ({
              ...(await look(page, signedIn, address, args.steps ?? [])),
              errors: page.errors
                .filter(({ url }) => url?.startsWith(app) !== true)
                .map(({ text, url }) =>
                  [text, ...(url === undefined ? [] : [url])]
                    .join(" ")
                    .split("\n")
                    .filter((line) => !line.includes(app))
                    .join("\n"),
                ),
            }),
          );
          const said = [
            ...notes,
            errors.length === 0
              ? "The page logged no errors."
              : `The page logged ${errors.length === 1 ? "an error" : `${errors.length} errors`}:\n${errors.slice(0, MOST_ERRORS).join("\n")}`,
            `On the screen:\n${words.slice(0, MOST_WORDS) || "(no words)"}`,
          ].join("\n\n");
          return {
            output: [
              { type: "text" as const, text: said },
              {
                type: "image" as const,
                mimeType: "image/png",
                data: picture,
              },
            ],
            ...(notes.length === 0 ? {} : { isError: true as const }),
          };
        } finally {
          await signedIn.leave();
        }
      });
      turn = run.catch(() => {});
      try {
        return await run;
      } catch (error) {
        return refusal(
          `Could not look at the screen: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  });
}
