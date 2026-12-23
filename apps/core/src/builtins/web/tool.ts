// The web tools: `web_search` finds pages (./search.ts) and `web_fetch` reads one as text, with its scripts run when it
// is empty without them. Both only read, and what they bring back is marked as coming from outside.

import { defineExtension, defineTool } from "../../engine/durable.ts";
import { int, obj, opt, str } from "../../engine/schema.ts";
import { barred } from "../../fence/network.ts";
import { documentKind, documentText } from "../../files/documents/document.ts";
import { withPage } from "../../machine/chromium.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { admin } from "../admin/ops.ts";
import { outside } from "./outside.ts";
import { pageText, titleOf } from "./page-text.ts";
import { SOURCES, searchWeb } from "./search.ts";

/** A page is cut off here before it is read. */
const MOST_BYTES = 5 * 1024 * 1024;
const MOST_DOCUMENT_BYTES = 30 * 1024 * 1024;
const CUT = "The page was longer than 5 MB; only its start was read.";
/** A page with less text than this probably makes the rest with scripts. */
const FEW_CHARS = 500;
const TIMEOUT_MS = 30_000;
/** What one call returns by default; `start` reads on. */
const DEFAULT_CHARS = 20_000;
const AGENT = "Mozilla/5.0 (X11; Linux x86_64) Workstation/0.1";

/** The secrets a search provider's key can be saved as. */
const KEYS = SOURCES.flatMap(({ key }) => key ?? []).join(" or ");

const text = (body: string) => ({
  output: [{ type: "text" as const, text: body }],
});
const refusal = (why: string) => ({
  output: [{ type: "text" as const, text: why }],
  isError: true as const,
});

/** The body, read up to a limit. */
async function readBody(
  response: Response,
  most: number,
): Promise<{ body: Buffer; cut: boolean }> {
  const reader = response.body?.getReader();
  if (reader === undefined) return { body: Buffer.alloc(0), cut: false };
  const chunks: Uint8Array[] = [];
  let size = 0;
  let cut = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) {
      cut = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return { body: Buffer.concat(chunks), cut };
}

function signalFor(outer: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  return outer === undefined ? timeout : AbortSignal.any([outer, timeout]);
}

/** Fetches an address, held at each step to the sites the project may reach. */
async function reach(
  url: URL,
  folder: string | undefined,
  options: RequestInit,
): Promise<Response> {
  for (let at = url, steps = 0; steps < 20; steps++) {
    const why = barred(folder, at.hostname);
    if (why !== undefined) throw new Error(why);
    const response = await fetch(at, { ...options, redirect: "manual" });
    const next = response.headers.get("location");
    if (response.status < 300 || response.status > 399 || next === null)
      return response;
    await response.body?.cancel();
    at = new URL(next, at);
  }
  throw new Error("it leads on and on");
}

type Reading = { whole: string; title?: string | undefined; note?: string };

async function readDocument(
  response: Response,
  kind: string,
  signal: AbortSignal | undefined,
): Promise<Reading> {
  const { body, cut } = await readBody(response, MOST_DOCUMENT_BYTES);
  if (cut) throw new Error("the file is over 30 MB.");
  return { whole: await documentText(kind, body, signal) };
}

/**
 * A page's text. One that is nearly empty until its scripts have run is opened in the headless browser instead, when
 * there is one.
 */
async function readPage(
  response: Response,
  type: string,
  signal: AbortSignal | undefined,
  folder: string | undefined,
): Promise<Reading> {
  const { body, cut } = await readBody(response, MOST_BYTES);
  const html = body.toString("utf8");
  if (!/html/.test(type) && !/^\s*<(!doctype|html)/i.test(html))
    return { whole: html, ...(cut ? { note: CUT } : {}) };
  const plain = {
    whole: pageText(html, response.url),
    title: titleOf(html),
    ...(cut ? { note: CUT } : {}),
  };
  if (
    !response.ok ||
    plain.whole.length >= FEW_CHARS ||
    !/<script\b/i.test(html)
  )
    return plain;
  try {
    const { ran, url } = await withPage(
      { width: 1280, height: 900, timeoutMs: TIMEOUT_MS, signal, folder },
      async (page) => {
        await page.open(response.url);
        await page.settle();
        return page.run<{ ran: string; url: string }>(
          "({ ran: document.documentElement.outerHTML, url: location.href })",
        );
      },
    );
    const whole = pageText(ran, url);
    return whole.length > plain.whole.length
      ? { whole, title: titleOf(ran), note: "Read after its scripts ran." }
      : plain;
  } catch (error) {
    signal?.throwIfAborted();
    return {
      ...plain,
      note: `This page needs its scripts to show more, and they could not be run: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export const webFetch = defineTool({
  name: "web_fetch",
  description:
    'Read a web page or file at an http or https address, as text: an HTML page comes back as its readable text with links as "text (url)"; PDF and Office files as their text; JSON and plain text as they are. Long pages come in parts: call again with start to read on.',
  parameters: obj({
    url: str({
      description: "The full address, starting with http:// or https://.",
    }),
    start: opt(
      int({
        description:
          "The character to start from, to read on in a long page. Default 0.",
      }),
    ),
    maxChars: opt(
      int({
        description: `How many characters to return. Default ${DEFAULT_CHARS}.`,
      }),
    ),
  }),
  replay: "safe",
  execute: async (args, api, context) => {
    let url: URL;
    try {
      url = new URL(args.url.trim());
    } catch {
      return refusal("That is not a full web address.");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:")
      return refusal("Only http and https addresses can be read.");
    let response: Response;
    try {
      response = await reach(url, api.env?.cwd, {
        headers: {
          "user-agent": AGENT,
          accept: "text/html,application/json,text/*;q=0.9,*/*;q=0.5",
        },
        signal: signalFor(context.abortSignal),
      });
    } catch (error) {
      return refusal(
        `Could not read ${url.toString()}: ${error instanceof Error ? error.message : "the request failed"}.`,
      );
    }
    const type = response.headers.get("content-type") ?? "";
    const document = documentKind(new URL(response.url).pathname, type);
    if (
      document === undefined &&
      /^(image|audio|video|font)\/|application\/(octet-stream|zip)/.test(type)
    ) {
      await response.body?.cancel();
      return refusal(
        `${response.url} is ${type}, not text, so it cannot be read here.`,
      );
    }
    let read: Reading;
    try {
      read =
        document !== undefined && response.ok && !/html/.test(type)
          ? await readDocument(response, document, context.abortSignal)
          : await readPage(response, type, context.abortSignal, api.env?.cwd);
    } catch (error) {
      return refusal(
        `Could not read ${response.url}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const { title, note } = read;
    const whole =
      title === undefined ? read.whole : `${title}\n\n${read.whole}`;
    const start = Math.max(0, args.start ?? 0);
    const size = Math.min(
      Math.max(args.maxChars ?? DEFAULT_CHARS, 500),
      100_000,
    );
    const part = whole.slice(start, start + size);
    const head = [
      `${response.status} ${response.url}`,
      start + size < whole.length
        ? `Characters ${start}–${start + part.length} of ${whole.length}; call again with start ${start + part.length} to read on.`
        : start > 0
          ? `Characters ${start}–${whole.length} of ${whole.length}.`
          : undefined,
      note,
    ].filter((line) => line !== undefined);
    return {
      ...text(
        `${head.join("\n")}\n${outside(response.url, part || "(no text)")}`,
      ),
      ...(response.ok ? {} : { isError: true as const }),
    };
  },
});

const webSearch = defineTool({
  name: "web_search",
  description:
    "Search the web and get the top results: title, address and a snippet each. Read a result with web_fetch.",
  parameters: obj({
    query: str({ description: "What to search for." }),
    count: opt(int({ description: "How many results, 1 to 20. Default 8." })),
  }),
  replay: "safe",
  execute: async (args, api, context) => {
    const why = barred(api.env?.cwd, "Web search");
    if (why !== undefined) return refusal(why);
    const query = args.query.trim();
    if (query === "") return refusal("Give something to search for.");
    const { results, by, notes } = await searchWeb(
      {
        query,
        count: Math.min(Math.max(args.count ?? 8, 1), 20),
        signal: signalFor(context.abortSignal),
      },
      admin.ops?.host.env.secrets?.values() ?? {},
    );
    if (by === undefined)
      return refusal(
        `The search did not work. This says nothing about what is out there.\n${notes.join("\n")}\nTry again later, or read an address you know with web_fetch. For a dependable search the person can save a ${KEYS} secret in Preferences.`,
      );
    const said = [
      ...notes,
      ...(notes.length > 0 && by.covers !== undefined
        ? [`These are from ${by.name}: ${by.covers}.`]
        : []),
    ];
    return text(
      [
        ...said,
        results.length === 0
          ? `No results for "${query}".`
          : outside(
              by.name,
              results
                .map(
                  (item, index) =>
                    `${index + 1}. ${item.title}\n${item.url}${item.snippet === "" ? "" : `\n${item.snippet}`}`,
                )
                .join("\n\n"),
            ),
      ].join("\n"),
    );
  },
});

export function webGroup(): ToolGroupEntry {
  return {
    id: "web",
    name: "Web",
    description:
      "Search the web and read pages. What a page says can try to steer an agent.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: "web_search",
        label: "Search",
        description: `Search the web for pages. A ${KEYS} secret makes it dependable.`,
        enabledByDefault: true,
        card: {
          use: "Facts that may have changed, or that you do not know.",
          avoid: "What the folder's files already say.",
          with: ["web_fetch"],
        },
      },
      {
        name: "web_fetch",
        label: "Read a page",
        description: "Read a web page, PDF or Office file as text.",
        enabledByDefault: true,
        card: {
          use: "Reading a page whose address you have.",
          avoid: "Finding pages: web_search. Clicking or typing: browser.",
          with: ["web_search", "browser"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-web",
      tools: [webSearch, webFetch],
    }),
    registrations: [webSearch, webFetch],
  };
}
