// The `studio_screen` tool: opens a studio's screen in a headless browser of its own, does a few things in it, and
// gives the agent a picture, the words on it and the errors the page logged (look.ts).
import type { StudioHost } from "../../../apps/studios/host.ts";
import { steps } from "../../../computer/machine/page-steps.ts";
import {
  defineTool,
  type ToolRegistration,
} from "../../../models/engine/durable.ts";
import { obj, opt, str } from "../../../models/engine/schema.ts";
import { refusal, takeALook, type Visit } from "./look.ts";

export const SCREEN_TOOL = "studio_screen";

export function screenTool(core: {
  host: StudioHost | undefined;
  visit: (() => Promise<Visit>) | undefined;
}): ToolRegistration {
  return defineTool({
    name: SCREEN_TOOL,
    deferred: true,
    description:
      "Look at a studio's screen as the person sees it: opens it in a separate browser, does the steps you give, and returns a picture, the words on it, the errors the page logged and how quick each press was. Use it after you change a studio's screens, and to try its main actions. The steps act on the studio's real data. The studio must be on.",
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
      return takeALook(
        visit,
        () => {
          const studio = host.get(args.id.trim());
          if (!studio.enabled)
            return { why: `${studio.name} is off: switch it on first.` };
          if (studio.webVersion === undefined)
            return {
              why: studio.error ?? `${studio.name} has no screens to look at.`,
            };
          return {
            address: `#/studios/${studio.id}/${encodeURIComponent(args.screen ?? "")}`,
            target: "document.querySelector('[data-studio-screen]')",
            // The studio has no such screen, or its screens failed to load.
            instead: "document.querySelector('[data-studio-missing]')",
            missing:
              "The screen did not open. Either the studio has no screen of that id, or its screens failed to load.",
            frame: "studio-screen",
            timed: `/api/studios/${studio.id}/api/`,
            todo: args.steps ?? [],
          };
        },
        context.abortSignal,
      );
    },
  });
}
