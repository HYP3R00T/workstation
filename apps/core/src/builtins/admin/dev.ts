// Workstation's own development: its preview copy, and merging finished work.

import { DEFAULT_ADMIN_MODE } from "@workstation/protocol/settings";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { readOwnerRequest } from "../../tools/agent/owner-request.ts";
import { AskSignal } from "../../tools/ask.ts";
import { ALLOWS, type Finished, SILENT } from "../../worktrees/finished.ts";
import { askPerson, WAITING } from "../agree.ts";
import type { AdminOps } from "./ops.ts";
import { adminTool, modeRank, refusal, text } from "./tool.ts";

const CHANGED =
  "needed, one to three plain sentences for the card: what the owner will notice, and where to look.";

const part = (title: string, lines: readonly string[]): string[] =>
  lines.length === 0
    ? []
    : [title, lines.map((line) => `- ${line}`).join("\n")];

/**
 * Asks the person to move the Workstation that runs to a finished commit, and starts that once they said yes. With
 * `merge` the same yes first merges dev, which must still be at that commit, into the main branch. `changed` is what the
 * agent says of it: agents forget to say it before the card.
 */
async function askUpdate(
  want: string | undefined,
  changed: string | undefined,
  ops: AdminOps,
  api: Parameters<typeof askPerson>[2],
  context: Parameters<typeof askPerson>[3],
  merge = false,
) {
  const words = changed?.replace(/\s+/g, " ").trim() ?? "";
  if (words === "" || words.length > 600)
    return refusal(
      "Give `changed`: in one to three plain sentences, what the owner will notice and where to look. The card shows it.",
    );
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
    return refusal(
      `The Workstation that runs has all of that already.${merge ? " Merge without update." : ""}`,
    );
  const commit = next.commit.slice(0, 7);
  const said = await askPerson(
    {
      title: merge
        ? `Merge dev into the main branch and update Workstation to ${commit}?`
        : `Update Workstation to ${commit}?`,
      message: [
        `${merge ? "The merge comes first, once every check has passed. When that fails, nothing you run changes. " : ""}It restarts once running answers have ended, and goes back by itself if it does not run well.${next.lacks ? ` It leaves out ${next.lacks} ${next.lacks === 1 ? "change" : "changes"} that run now.` : ""}`,
        ...part(ALLOWS, next.allows),
        ...part(SILENT, next.silent),
        ...part("All changes:", next.subjects),
        // Last, so that no words of the agent's stand before Core's.
        `In the agent's words: ${words}`,
      ].join("\n\n"),
      kind: "confirm",
    },
    "Preferences, About",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  const { id: work } = await ops.host.work.recordWork({
    title: `${merge ? "Merge dev and update" : "Update"} Workstation to ${commit}`,
    owner: "athena",
    requestedBy: Number(api.conversationId),
    state: "running",
  });
  try {
    if (merge)
      return text(
        `The owner said yes. ${await ops.merge({ action: "now", work, update: next.commit })}`,
      );
    await ops.update(next.commit, work);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    await ops.host.work.settleWork((row) => row.id === work, "failed", why);
    return refusal(why);
  }
  return text(
    `The owner said yes. The update to ${commit} is being made and tried, for some minutes. Then Workstation restarts, once running turns have ended, so end yours now. Core starts a turn for you here when it has ended, and says how it went.`,
  );
}

const shown = ({ previews }: AdminOps): string[] =>
  previews === undefined
    ? []
    : previews.list
        .list()
        .map(
          ({ id, kind, folder, state }) =>
            `Preview ${previews.page()}/#/preview/${id}: ${kind === "core" ? "a second Workstation" : "the page"} from ${folder}, ${state}.`,
        );

export const adminDev = adminTool({
  name: "admin_dev",
  deferred: true,
  globalOnly: true,
  label: "Dev worktree",
  summary:
    "Workstation's own development: where it stands, start or stop a preview, and ask you to update the Workstation you run.",
  description:
    "Workstation's development: status says whether there is a dev worktree (a checkout beside Workstation's folder on dev, made only by a project with Dev worktree on) and where it stands; without one, development happens in Workstation's development folder. The Workstation the owner runs is a copy apart from both, which agents can only read. sync brings the main branch's new commits into the dev worktree (only when nothing is uncommitted). preview lets the owner try a change before it is in what they run, from `folder`, or the dev worktree, or else the development folder. For a change to the web app alone it is the changed page on their own conversations, where they can read and chat. With core: true, for any change to Core, it is a second Workstation on a copy of their data, on the built-in model, that does nothing by itself; project folders are the real ones. Both take minutes the first time, replace the preview from before, and end by themselves when unused. It returns one link to send the owner, which opens in their app. stop_preview ends the ones of that folder. update asks the owner, on a card, to move the Workstation they run to finished, committed and checked work: the newest on the main branch, or `commit`, such as dev. To merge dev as well, use admin_merge with update: true. This tool never makes a dev worktree.",
  parameters: obj({
    action: oneOf([
      ...(["status", "sync", "preview", "stop_preview", "update"] as const),
    ]),
    core: opt(bool({ description: "preview: the change is in Core too." })),
    folder: opt(
      str({ description: "preview: the checkout, such as a worktree." }),
    ),
    commit: opt(str({ description: "update: a commit or branch." })),
    changed: opt(str({ description: `update: ${CHANGED}` })),
  }),
  replay: "unsafe",
  first: async (args, ops, api, context) =>
    args.action === "update"
      ? askUpdate(args.commit, args.changed, ops, api, context)
      : undefined,
  act: async (args, _w, ops) => {
    if (args.action === "update") throw new Error("It was asked already.");
    if (args.action === "status")
      return [await ops.dev("status"), ...shown(ops)].join("\n");
    if (args.action === "sync") return ops.dev("sync");
    if (ops.previews === undefined)
      return "There are no previews here: this is one.";
    const { list, page } = ops.previews;
    const folder = args.folder ?? (await list.folders())[0] ?? "";
    if (args.action === "stop_preview") {
      const ended = list
        .list()
        .filter(
          (one) =>
            one.signedIn !== true &&
            (args.folder === undefined || one.folder === args.folder),
        );
      for (const { id } of ended) await list.stop(id);
      return ended.length === 0 ? "No preview was open." : "Ended.";
    }
    const { id } = await list.start(
      folder,
      args.core === true ? "core" : "page",
      false,
    );
    const made = await list.made(id);
    if (made.state === "failed")
      return `The preview could not be made: ${made.problem}`;
    return [
      `The preview of ${made.folder} is ready. Send the owner this link, and nothing else to open: ${page()}/#/preview/${id}`,
      args.core === true
        ? "It has none of their sign-ins. To look at it yourself: `node scripts/preview.ts status`."
        : "What they write there reaches you marked as from a preview, and approves nothing.",
    ].join("\n");
  },
});

export const adminMerge = adminTool({
  name: "admin_merge",
  deferred: true,
  globalOnly: true,
  label: "Merge dev",
  summary:
    "Merge Workstation's dev branch into its main branch, now or at a set time, after you confirm and only when the checks pass. What you run stays as it is, unless your yes was to the update too.",
  description:
    "Merge Workstation's dev branch into its main branch: in a temporary worktree, after the checks, and through a pull request when main has a remote. With update: true, for now only, the owner gets one card for the merge and for moving what they run to it, and their yes does both. Ask for that when finished, committed and checked work is on dev; it needs no request of theirs first. Without it what they run does not change. Core tells you here how it went. A merge alone: use it only when the owner asks for a merge, in this turn's message or in the request whose result this turn follows up; with neither in hand, now and schedule ask them to confirm on a card first. schedule takes `at`, a local time YYYY-MM-DD HH:MM. list shows scheduled merges and the last outcomes; cancel takes the timer's name from list.",
  parameters: obj({
    action: oneOf(["now", "schedule", "list", "cancel"] as const),
    at: opt(
      str({ description: "With schedule: local time, YYYY-MM-DD HH:MM." }),
    ),
    update: opt(
      bool({
        description:
          "With now: update what the owner runs to the merge as well.",
      }),
    ),
    changed: opt(str({ description: `With update: ${CHANGED}` })),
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
      if (args.update === true)
        return args.action === "now"
          ? askUpdate("dev", args.changed, ops, api, context, true)
          : refusal("update goes with now only.");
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
