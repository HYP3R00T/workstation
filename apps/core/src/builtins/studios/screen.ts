// The `studio_screen` tool: opens a studio's screen in a headless browser of its own, does a few things in it, and
// gives the agent a picture, the words on it and the errors the page logged. The browser signs in to Core with a
// session that ends with the look, and one look runs at a time.
import { setTimeout as delay } from "node:timers/promises";
import {
  defineTool,
  type ToolExecutionResult,
  type ToolRegistration,
} from "../../engine/durable.ts";
import { obj, opt, str } from "../../engine/schema.ts";
import { type Page, withPage } from "../../machine/chromium.ts";
import { type Step, steps, takeAll } from "../../machine/page-steps.ts";
import type { StudioHost } from "../../studios/host.ts";

export const SCREEN_TOOL = "studio_screen";

/** A sign-in to the web app for one look. */
export type Visit = {
  url: string;
  cookie: { name: string; value: string };
  /** Ends the session. */
  leave: () => Promise<unknown>;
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

/** Where its controls are: the studio's screen, and the dialogs and menus over the page, never the app around it. */
const AREAS = `[${SCREEN}, ...[...document.body.children].filter((item) => item.id !== 'root')].filter(Boolean)`;

/** What one look at a screen gives: its words, the errors, the picture, and what went wrong on the way. */
async function look(
  page: Page,
  visit: Visit,
  address: string,
  todo: readonly Step[],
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
    const failed = await takeAll(page, todo, AREAS);
    if (failed !== undefined) notes.push(failed);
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
      steps: steps("What to do before the picture, in order."),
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
