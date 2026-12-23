// Workstation's own development: its preview copy, and merging finished work.

import { DEFAULT_ADMIN_MODE } from "@workstation/protocol/settings";
import { obj, oneOf, opt, str } from "../../engine/schema.ts";
import { readOwnerRequest } from "../../tools/agent/owner-request.ts";
import { AskSignal } from "../../tools/ask.ts";
import type { Finished } from "../../worktrees/finished.ts";
import { askPerson, WAITING } from "../agree.ts";
import type { AdminOps } from "./ops.ts";
import { adminTool, modeRank, refusal, text } from "./tool.ts";

/** Asks the person to move the Workstation that runs to a finished commit, and starts that once they said yes. */
async function askUpdate(
  want: string | undefined,
  ops: AdminOps,
  api: Parameters<typeof askPerson>[2],
  context: Parameters<typeof askPerson>[3],
) {
  let next: Finished;
  try {
    // What the card names is what the yes is for, also when more is committed meanwhile.
    next = JSON.parse(
      await api.memo(
        "workstation.update",
        JSON.stringify(await ops.next(want)),
        context,
      ),
    ) as Finished;
  } catch (error) {
    return refusal(error instanceof Error ? error.message : String(error));
  }
  if (next.subjects.length === 0)
    return refusal("The Workstation that runs has all of that already.");
  const commit = next.commit.slice(0, 7);
  const said = await askPerson(
    {
      title: `Update Workstation to ${commit}?`,
      message: `It restarts once running answers have ended, and goes back by itself if it does not run well.\n\n${next.subjects.map((subject) => `- ${subject}`).join("\n")}`,
      kind: "confirm",
    },
    "Preferences, About",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  await ops.update(next.commit);
  return text(
    `The update to ${commit} is being made and tried, for some minutes. Then Workstation restarts, once running turns have ended, so end yours. Status says how it went.`,
  );
}

export const adminDev = adminTool({
  name: "admin_dev",
  deferred: true,
  globalOnly: true,
  label: "Dev worktree",
  summary:
    "Workstation's own development: where it stands, start or stop a preview, and ask you to update the Workstation you run.",
  description:
    "Workstation's development: status says whether there is a dev worktree (a checkout beside Workstation's folder on dev, made only by a project with Dev worktree on) and where it stands; without one, development happens in Workstation's development folder. The Workstation the owner runs is a copy apart from both, which agents can only read. sync brings the main branch's new commits into the dev worktree (only when nothing is uncommitted). preview starts a second Core on its own port, from the dev worktree or else the development folder, with a copy of the owner's data, and returns its address and a one-time sign-in link: share it only when the owner asks to try a change. It takes minutes the first time (install and build). stop_preview stops it. update asks the owner, on a card, to move the Workstation they run to finished, committed and checked work: the newest, or `commit`. This tool never makes a dev worktree.",
  parameters: obj({
    action: oneOf([
      ...(["status", "sync", "preview", "stop_preview", "update"] as const),
    ]),
    commit: opt(str({ description: "update: a commit or branch." })),
  }),
  replay: "unsafe",
  first: async (args, ops, api, context) =>
    args.action === "update"
      ? askUpdate(args.commit, ops, api, context)
      : undefined,
  act: async (args, _w, ops) => {
    if (args.action === "update") throw new Error("It was asked already.");
    return ops.dev(args.action);
  },
});

export const adminMerge = adminTool({
  name: "admin_merge",
  deferred: true,
  globalOnly: true,
  label: "Merge dev",
  summary:
    "Merge Workstation's dev branch into its main branch, now or at a set time, after you confirm and only when the checks pass. What you run stays as it is.",
  description:
    "Merge Workstation's dev branch into its main branch: in a temporary worktree, after the checks, and through a pull request when main has a remote. What the owner runs does not change: that is update of admin_dev. The outcome lands in the work ledger. Use it only when the owner asks for a merge, in this turn's message or in the request whose result this turn follows up; with neither in hand, now and schedule ask them to confirm on a card first. schedule takes `at`, a local time YYYY-MM-DD HH:MM. list shows scheduled merges and the last outcomes; cancel takes the timer's name from list.",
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
      // A merge changes the main branch. When the owner's own request is in hand (their message, or Core's quote of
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
