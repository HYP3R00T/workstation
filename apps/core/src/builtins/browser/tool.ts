// The `browser` tool: a page an agent opens and works on, in a headless browser of its own with an empty profile, so
// nothing the owner is signed in to is there. The page stays open between calls and closes when the agent's turn ends,
// after some quiet minutes, or when it runs out of its time or memory.
import {
  defineExtension,
  defineTool,
  GenerationTask,
  hook,
} from "../../engine/durable.ts";
import { bool, obj, opt, str } from "../../engine/schema.ts";
import { type OpenPage, onPage, openPage } from "../../machine/chromium.ts";
import { controls, steps, takeAll } from "../../machine/page-steps.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { outside } from "../web/outside.ts";
import { pageText } from "../web/page-text.ts";

const SIZE = { width: 1280, height: 900 };
const CALL_MS = 60_000;
const QUIET_MS = 3 * 60_000;
/** Browsers open at once, over all conversations: each may use 1.5 GB. */
const MOST_OPEN = 2;
const MOST_CHARS = 12_000;

type Session = { open: Promise<OpenPage>; quiet: NodeJS.Timeout | undefined };

const sessions = new Map<number, Session>();

/** Closes a conversation's page, if it has one. */
export async function closeBrowser(id: number): Promise<void> {
  const session = sessions.get(id);
  if (session === undefined) return;
  sessions.delete(id);
  clearTimeout(session.quiet);
  await session.open.then((open) => open.close()).catch(() => {});
}

const refusal = (why: string) => ({
  output: [{ type: "text" as const, text: why }],
  isError: true as const,
});

const browserTool = defineTool({
  name: "browser",
  deferred: true,
  description:
    "Open a web page in a browser of your own and use it: click, fill in fields, press keys, and get what it shows. The page stays open for your next call until your turn ends. It is signed in nowhere. web_fetch is enough for only reading.",
  parameters: obj({
    url: opt(
      str({
        description:
          "The http or https address to open. Without it, go on with the page that is open.",
      }),
    ),
    steps: steps("What to do on the page, in order."),
    picture: opt(
      bool({ description: "Also get a picture of the page. Default false." }),
    ),
  }),
  replay: "unsafe",
  execute: async (args, api, context) => {
    const id = Number(api.conversationId);
    let session = sessions.get(id);
    if (args.url === undefined && session === undefined)
      return refusal("No page is open: give the url to open.");
    if (args.url !== undefined) {
      const url = URL.parse(args.url.trim());
      if (url === null || !/^https?:$/.test(url.protocol))
        return refusal("Give a full http or https address.");
    }
    if (session === undefined) {
      if (sessions.size >= MOST_OPEN)
        return refusal(
          "Other conversations have the browsers in use. Try again in a minute, or read the page with web_fetch.",
        );
      session = { open: openPage(SIZE), quiet: undefined };
      sessions.set(id, session);
    }
    clearTimeout(session.quiet);
    try {
      const open = await session.open;
      return await onPage(
        open,
        { timeoutMs: CALL_MS, signal: context.abortSignal },
        async (page) => {
          if (args.url !== undefined) {
            await page.open(args.url.trim());
            await page.settle();
          }
          const failed = await takeAll(page, args.steps ?? []);
          if ((args.steps?.length ?? 0) > 0) await page.settle(5_000);
          const { html, url, title } = await page.run<{
            html: string;
            url: string;
            title: string;
          }>(
            "({ html: document.documentElement.outerHTML, url: location.href, title: document.title })",
          );
          const words = pageText(html, url);
          const { fields, buttons } = await controls(page);
          const shown = [
            title,
            ...(fields.length === 0 ? [] : [`Fields: ${fields.join(", ")}`]),
            ...(buttons.length === 0 ? [] : [`Buttons: ${buttons.join(", ")}`]),
            "",
            words.slice(0, MOST_CHARS) || "(no words)",
            ...(words.length > MOST_CHARS
              ? [`… ${words.length - MOST_CHARS} more characters.`]
              : []),
          ].join("\n");
          return {
            output: [
              {
                type: "text" as const,
                text: [
                  ...(failed === undefined ? [] : [failed]),
                  outside(url, shown),
                ].join("\n"),
              },
              ...(args.picture === true
                ? [
                    {
                      type: "image" as const,
                      mimeType: "image/png",
                      data: await page.picture(),
                    },
                  ]
                : []),
            ],
            ...(failed === undefined ? {} : { isError: true as const }),
          };
        },
      );
    } catch (error) {
      // It ran out of time or memory, was stopped, or did not open: the next call starts afresh.
      await closeBrowser(id);
      return refusal(
        `${error instanceof Error ? error.message : String(error)} The browser is closed.`,
      );
    } finally {
      if (sessions.get(id) === session)
        session.quiet = setTimeout(() => void closeBrowser(id), QUIET_MS);
      session.quiet?.unref();
    }
  },
});

export function browserGroup(): ToolGroupEntry {
  return {
    id: "browser",
    name: "Browser",
    description:
      "Use web pages in a separate, empty browser. Never yours, and signed in nowhere.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: browserTool.name,
        label: "Use a page",
        description: "Open a page, click, type and look at it.",
        enabledByDefault: true,
        card: {
          use: "A page that must be clicked or filled in, or seen: a site being built, a form, a search inside a site.",
          avoid: "Only reading: web_fetch. A studio's screen: studio_screen.",
          with: ["web_fetch", "web_search"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-browser",
      tools: [browserTool],
      hooks: [
        hook(GenerationTask, {
          onYield: async (_, api) => {
            await closeBrowser(Number(api.conversationId));
            return undefined;
          },
        }),
      ],
    }),
    registrations: [browserTool],
  };
}
