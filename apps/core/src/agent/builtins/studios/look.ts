// One look at a page of the web app as the person sees it: a headless browser of its own opens the page, does a few
// things in it, and gives a picture, the words on it and the errors it logged. The browser signs in to Core with a
// session that ends with the look, and one look runs at a time.
import { setTimeout as delay } from "node:timers/promises";
import { type Page, withPage } from "../../../computer/machine/chromium.ts";
import { type Step, takeAll } from "../../../computer/machine/page-steps.ts";
import { linesText, type View } from "../../../computer/machine/page-view.ts";
import type { ToolExecutionResult } from "../../../models/engine/durable.ts";
import { type Auth, cookieAt } from "../../../safety/auth/auth.ts";

/** A sign-in to the web app for one look. */
export type Visit = {
  url: string;
  cookie: { name: string; value: string };
  /** Ends the session. */
  leave: () => Promise<unknown>;
};

const SIZE = { width: 1280, height: 800 };
const LOOK_MS = 60_000;
/** How long the app and what is looked at may take to show. */
const LOAD_MS = 20_000;
/** How long it gets to settle, after it opens and after each step. */
const SETTLE_MS = 700;
const MOST_WORDS = 6_000;
const MOST_ERRORS = 10;
/** An answer that takes longer than this is felt as a wait. */
const SLOW_MS = 100;
const MOST_SLOW = 8;

const SETUP = "document.querySelector('[data-onboarding-body]')";

export type Sight = {
  /** The page, as the part of its address after the app's. */
  address: string;
  /** Finds what is looked at, as an expression in the page. */
  target: string;
  /** Finds what the app shows in its place when it is not there. */
  instead?: string;
  /** Said when it is not there. */
  missing: string;
  /** What to do before the picture. */
  todo?: readonly Step[];
  /** The picture is of it alone, not of the page. */
  close?: boolean;
  /** The frame inside it that has the words and the controls, by its name. */
  frame?: string;
  /** Says how quick it is, too: each press, and what it asks at addresses that start with this. */
  timed?: string;
};

export const refusal = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
  isError: true as const,
});

/** What one look gives: the words, the picture, and what went wrong on the way. */
async function look(
  page: Page,
  visit: Visit,
  {
    address,
    target,
    instead = "null",
    missing,
    todo = [],
    close,
    frame,
    timed,
  }: Sight,
): Promise<{
  notes: string[];
  faults: string[];
  times: string[];
  words: string;
  picture: string;
}> {
  await signIn(page, visit);
  await page.open(`${visit.url}/${address}`);
  const notes: string[] = [];
  const times: string[] = [];
  await page.until(`!!(${target} ?? ${instead} ?? ${SETUP})`, LOAD_MS);
  let clip: object | undefined;
  let inside: Page | undefined;
  if (await page.run<boolean>(`!!${SETUP}`))
    notes.push(
      "Workstation's first-run setup covers the page: the person has to finish or skip it.",
    );
  else if (await page.run<boolean>(`!!${target}`)) {
    // A frame that failed to draw is taken away again, and what failed is in its place.
    if (frame !== undefined) {
      await page.until(
        `document.querySelector('iframe[name=${frame}]')?.style.visibility !== 'hidden'`,
        LOAD_MS,
      );
      inside = await page.within(frame);
    }
    await delay(SETTLE_MS);
    // Its own controls, and the dialogs and menus over the page, never the app around it.
    const failed = await takeAll(
      inside ?? page,
      todo,
      inside !== undefined
        ? "[document.body]"
        : `[${target}, ...[...document.body.children].filter((item) => item.id !== 'root')].filter(Boolean)`,
      timed === undefined ? undefined : times,
    );
    if (failed !== undefined) notes.push(failed);
    if (close) {
      clip = await page.run<object>(
        `(() => { const it = ${target}; it.scrollIntoView({ block: 'center' }); const { x, y, width, height } = it.getBoundingClientRect(); return { x, y, width, height, scale: 1.5 }; })()`,
      );
      await delay(SETTLE_MS);
    }
  } else notes.push(missing);
  if (timed !== undefined)
    times.push(
      ...(await page.run<string[]>(
        `performance.getEntriesByType('resource').filter(({ name, duration }) => new URL(name).pathname.startsWith(${JSON.stringify(timed)}) && duration > ${SLOW_MS}).sort((a, b) => b.duration - a.duration).slice(0, ${MOST_SLOW}).map(({ name, duration }) => 'answer of ' + new URL(name).pathname.slice(${timed.length}) + ': ' + Math.round(duration) + ' ms')`,
      )),
    );
  const { lines, faults } = await (inside ?? page).apart<View>(
    `workstationPage.view(${inside === undefined ? target : "null"} ?? document.querySelector('main') ?? document.body)`,
  );
  return {
    notes,
    faults,
    times,
    words: linesText(lines),
    picture: await page.picture(clip),
  };
}

/** Looks one after another: a browser takes a few hundred megabytes. */
let turn: Promise<unknown> = Promise.resolve();

export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = turn.then(work);
  turn = run.catch(() => {});
  return run;
}

/** Signs the browser in for this look. */
export const signIn = (page: Page, { cookie, url }: Visit): Promise<void> =>
  page.send("Network.setCookie", {
    ...cookie,
    url,
    httpOnly: true,
    sameSite: "Strict",
  });

/** Looks once, when the looks before it are done. `sight` may refuse instead, with the reason. */
export async function takeALook(
  visit: (() => Promise<Visit>) | undefined,
  sight: () => Sight | { why: string },
  signal: AbortSignal | undefined,
): Promise<ToolExecutionResult<never>> {
  if (visit === undefined)
    return refusal(
      "This Workstation runs without its web app, so there is no screen to look at.",
    );
  const run = inTurn(async () => {
    const at = sight();
    if ("why" in at) return refusal(at.why);
    const signedIn = await visit();
    try {
      // The app's own files: what they do wrong, and their lines in a stack, are not the studio's.
      const app = `${signedIn.url}/assets/`;
      const { notes, faults, times, words, picture, errors } = await withPage(
        { ...SIZE, timeoutMs: LOOK_MS, signal },
        async (page) => ({
          ...(await look(page, signedIn, at)),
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
        ...(faults.length === 0 ? [] : [`Looks broken:\n${faults.join("\n")}`]),
        ...(times.length === 0
          ? []
          : [`How quick it is:\n${times.join("\n")}`]),
        `On the screen:\n${words.slice(0, MOST_WORDS)}`,
      ].join("\n\n");
      return {
        output: [
          { type: "text" as const, text: said },
          { type: "image" as const, mimeType: "image/png", data: picture },
        ],
        ...(notes.length === 0 ? {} : { isError: true as const }),
      };
    } finally {
      await signedIn.leave();
    }
  });
  try {
    return await run;
  } catch (error) {
    return refusal(
      `Could not look at the screen: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Signs in to the web app for one look, as someone who leaves right after. */
export const visitor =
  (auth: Auth, url: () => string, cookie: () => string, page: () => string) =>
  async (): Promise<Visit> => {
    const session = await auth.redeem(
      auth.issueCode("command").code,
      "An agent looking at a studio",
    );
    if (!session.ok) throw new Error("Could not sign in to Workstation.");
    return {
      url: url(),
      cookie: {
        name: cookieAt(cookie(), new URL(url()).host, page()),
        value: session.session,
      },
      leave: async () => void (await auth.revoke(session.id)),
    };
  };
