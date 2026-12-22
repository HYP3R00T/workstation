// Workstation's own development: its preview copy, and merging finished work.

import { DEFAULT_ADMIN_MODE } from "@workstation/protocol/settings";
import { obj, oneOf, opt, str } from "../../engine/schema.ts";
import { readOwnerRequest } from "../../tools/agent/owner-request.ts";
import { AskSignal } from "../../tools/ask.ts";
import { adminTool, modeRank, refusal } from "./tool.ts";

export const adminDev = adminTool({
  name: "admin_dev",
  deferred: true,
  globalOnly: true,
  label: "Dev worktree",
  summary:
    "Workstation's own dev worktree: where it stands, sync it from the main branch, and start or stop a preview of it.",
  description:
    "Workstation's development: status says whether there is a dev worktree (a checkout beside Workstation's folder on dev, made only by a project with Dev worktree on) and where it stands; without one, development happens in Workstation's folder. sync brings the main branch's new commits into the dev worktree (only when nothing is uncommitted). preview starts a second Core on its own port, from the dev worktree or else Workstation's folder, with a copy of the owner's data, and returns its address and a one-time sign-in link: share it only when the owner asks to try a change. It takes minutes the first time (install and build). stop_preview stops it. This tool never makes a dev worktree.",
  parameters: obj({
    action: oneOf(["status", "sync", "preview", "stop_preview"] as const),
  }),
  replay: "unsafe",
  act: async (args, _w, ops) => {
    return ops.dev(args.action);
  },
});

export const adminMerge = adminTool({
  name: "admin_merge",
  deferred: true,
  globalOnly: true,
  label: "Merge the dev worktree",
  summary:
    "Merge Workstation's dev branch into the branch you run, now or at a set time, after you confirm: checks first, a graceful restart, and a move back if Core does not come back healthy.",
  description:
    "Only when a dev worktree exists (status of admin_dev): merge Workstation's dev branch (dev) into the branch the owner runs, with scripts/merge-dev.ts: it merges in a temporary worktree, runs the checks, fast-forwards only if they pass, restarts Core gracefully (running turns finish first) and moves back if Core does not come back healthy. The outcome lands in the work ledger. Use it only when the owner asks for a merge, in this turn's message or in the request whose result this turn follows up; with neither in hand, now and schedule ask them to confirm on a card first. schedule takes `at`, a local time YYYY-MM-DD HH:MM. list shows scheduled merges and the last outcomes; cancel takes the timer's name from list.",
  parameters: obj({
    action: oneOf(["now", "schedule", "list", "cancel"] as const),
    at: opt(
      str({ description: "With schedule: local time, YYYY-MM-DD HH:MM." }),
    ),
    unit: opt(str({ description: "With cancel: the timer's name from list." })),
  }),
  replay: "unsafe",
  first: async (args, ops, api, context) => {
    if (args.action === "now" || args.action === "schedule") {
      if (
        args.action === "schedule" &&
        !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(args.at?.trim() ?? "")
      )
        return refusal("Give `at` as YYYY-MM-DD HH:MM, local time.");
      const mode = ops.adminMode?.() ?? DEFAULT_ADMIN_MODE;
      if (modeRank(mode) < modeRank("organize"))
        return refusal(
          `Blocked by Admin mode ("${mode}"): merging needs "organize" or higher.`,
        );
      // A merge restarts Core with new code. When the owner's own request is in hand (their message, or Core's quote of
      // it on the handoff whose result this turn follows up), that request is the go-ahead; otherwise the owner
      // confirms on a card, whatever the Admin mode.
      const owner = await readOwnerRequest(api, context);
      if (owner === undefined) {
        const state = await api.readSignal(AskSignal, "answer", context);
        if (state === undefined)
          return {
            kind: "sleep" as const,
            signals: [AskSignal.key("answer")],
          };
        const answer = state.kind === "value" ? state.value : undefined;
        if (answer?.outcome !== "answered" || answer.value !== true)
          return refusal(
            "The owner did not confirm the merge. Do not ask again unless they tell you to.",
          );
      }
    }
    return undefined;
  },
  act: async (args, w, ops) => {
    let work: string | undefined;
    if (args.action === "now" || args.action === "schedule")
      work = (
        await ops.host.work.recordWork({
          title:
            args.action === "now"
              ? "Merge dev"
              : `Merge dev at ${args.at?.trim()}`,
          owner: "athena",
          requestedBy: w.caller,
          state: args.action === "now" ? "running" : "queued",
        })
      ).id;
    return ops.merge({
      action: args.action,
      at: args.at,
      unit: args.unit,
      work,
    });
  },
});
