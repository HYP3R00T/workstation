// The `browser` tool: a page an agent opens and works on, in a headless browser of its own with an empty profile, so
// nothing the owner is signed in to is there (computer/machine/pages.ts).

import type { PageBox } from "@workstation/protocol";
import type { Page } from "../../../computer/machine/chromium.ts";
import { pictureOf } from "../../../computer/machine/page-pick.ts";
import { takeAll } from "../../../computer/machine/page-steps.ts";
import {
  changesText,
  linesText,
  troubleText,
  viewOf,
} from "../../../computer/machine/page-view.ts";
import {
  type Pages,
  SIZES,
  type SizeName,
} from "../../../computer/machine/pages.ts";
import { defineExtension, defineTool } from "../../../models/engine/durable.ts";
import { arr, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { steps } from "../page-steps.ts";
import { outside } from "../web/outside.ts";

const refusal = (why: string) => ({
  output: [{ type: "text" as const, text: why }],
  isError: true as const,
});

const image = (data: string) => ({
  type: "image" as const,
  mimeType: "image/png",
  data,
});

const browserTool = (pages: Pages) => {
  /** The page, or the part with what is around it; first as it was when the person pointed at that part. */
  const pictures = async (id: number, page: Page, part: string | undefined) => {
    if (part === undefined) return [image(await page.picture())];
    const before = pages.before(id, part);
    const box = await page.apart<PageBox>(
      `(() => { const part = workstationPage.part(${JSON.stringify(part)}); part.scrollIntoView({ block: "center" }); return workstationPage.boxOf(part); })()`,
    );
    return [
      ...(before === undefined ? [] : [image(before)]),
      image(await pictureOf(page, box)),
    ];
  };
  return defineTool({
    name: "browser",
    deferred: true,
    description:
      "Open a web page in a browser of your own, use it and see it: the page as lines with a ref such as e12 for each thing you can use, what changed after your steps, its console errors, failed requests and what looks broken. Give a url, or go on with the page that is open: it stays open between your turns. Works with a site on this computer, such as http://localhost:3000. It is signed in nowhere. After you change anything with a screen, open it here, also at phone size, look at the picture, and mend what is wrong before you say it is done. web_fetch is enough for only reading.",
    parameters: obj({
      url: opt(
        str({
          description:
            "The http or https address to open. Without it, go on with the open page.",
        }),
      ),
      size: opt(
        oneOf(Object.keys(SIZES), {
          description: "The window: desktop, tablet or phone. It stays so.",
        }),
      ),
      steps: steps("What to do on the page, in order."),
      part: opt(
        str({
          description: "See only this part: a ref or a CSS selector.",
        }),
      ),
      also: opt(
        arr(oneOf(["picture", "boxes", "log", "whole"]), {
          description:
            "picture: how it looks; of a part the person pointed at, before and now, which they see too. boxes: where each thing is and how large. log: all its console says. whole: the whole page again, not what changed.",
        }),
      ),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      const id = Number(api.conversationId);
      const also = new Set(args.also);
      if (args.url === undefined && !pages.has(id, api.env?.cwd))
        return refusal("No page is open: give the url to open.");
      if (args.url !== undefined) {
        const url = URL.parse(args.url.trim());
        if (url === null || !/^https?:$/.test(url.protocol))
          return refusal("Give a full http or https address.");
      }
      try {
        return await pages.use(
          id,
          context.abortSignal,
          async (page, open) => {
            if (args.size !== undefined)
              await pages.resize(id, args.size as SizeName);
            if (args.url !== undefined) {
              await page.open(args.url.trim());
              await page.settle();
            }
            const failed = await takeAll(page, args.steps ?? []);
            const { url, title } = await page.run<{
              url: string;
              title: string;
            }>("({ url: location.href, title: document.title })");
            const view = await viewOf(page, {
              part: args.part,
              boxes: also.has("boxes"),
            });
            if (view === undefined)
              return refusal(`There is no part "${args.part}" on the page.`);
            const plain = args.part === undefined && !also.has("boxes");
            const changes =
              plain &&
              !also.has("whole") &&
              args.url === undefined &&
              open.told?.address === url
                ? changesText(open.told.lines, view.lines)
                : undefined;
            if (plain) open.told = { address: url, lines: view.lines };
            const log = also.has("log")
              ? [
                  "Its console says:",
                  ...page.console
                    .slice(-50)
                    .map(
                      ({ level, text }) => `${level}: ${text.slice(0, 600)}`,
                    ),
                ]
              : [];
            const shown = [
              title,
              "",
              changes ?? linesText(view.lines),
              "",
              ...log,
              ...troubleText(page, view.faults),
            ].join("\n");
            return {
              output: [
                {
                  type: "text" as const,
                  text: [
                    ...(failed === undefined ? [] : [failed]),
                    outside(url, shown.trimEnd()),
                  ].join("\n"),
                },
                ...(also.has("picture")
                  ? await pictures(id, page, args.part)
                  : []),
              ],
              ...(failed === undefined ? {} : { isError: true as const }),
            };
          },
          api.env?.cwd,
        );
      } catch (error) {
        return refusal(
          `${error instanceof Error ? error.message : String(error)} The browser is closed.`,
        );
      }
    },
  });
};

export function browserGroup({ pages }: { pages: Pages }): ToolGroupEntry {
  const tool = browserTool(pages);
  return {
    id: "browser",
    name: "Browser",
    description:
      "Use web pages in a separate, empty browser. Never yours, and signed in nowhere.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: tool.name,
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
    extension: defineExtension({ name: "workstation-browser", tools: [tool] }),
    registrations: [tool],
  };
}
