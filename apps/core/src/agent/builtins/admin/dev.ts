// admin_dev: Workstation's own development: Workstation Dev, merging finished work, and stable versions.

import { DEFAULT_ADMIN_MODE } from "@workstation/protocol/settings";
import {
  ALLOWS,
  type Finished,
  SILENT,
} from "../../../computer/worktrees/finished.ts";
import { bool, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import { readOwnerRequest } from "../../tools/agent/owner-request.ts";
import { AskSignal } from "../../tools/ask.ts";
import { askPerson, WAITING } from "../agree.ts";
import type { AdminOps } from "./ops.ts";
import { askRelease } from "./release.ts";
import {
  adminTool,
  modeRank,
  refusal,
  type ToolApi,
  type ToolContext,
  type ToolResult,
  text,
} from "./tool.ts";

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
    "Preferences, System",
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

type Merge = {
  action: "merge" | "schedule";
  at?: string | undefined;
  update?: boolean | undefined;
  changed?: string | undefined;
};

/** What comes before a merge: the yes it needs, or why it cannot be. Undefined once it may go on. */
async function beforeMerge(
  args: Merge,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<ToolResult | undefined> {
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
    return args.action === "merge"
      ? askUpdate("dev", args.changed, ops, api, context, true)
      : refusal("update goes with merge only.");
  // A merge changes the main branch. When the owner's own request is in hand (their message, or Core's quote of
  // it on the handoff whose result this turn follows up), that request is the go-ahead; otherwise the owner
  // confirms on a card, whatever the Admin mode.
  const owner = await readOwnerRequest(api, context);
  if (owner !== undefined) return undefined;
  const state = await api.readSignal(AskSignal, "answer", context);
  if (state === undefined)
    return { kind: "sleep" as const, signals: [AskSignal.key("answer")] };
  const answer = state.kind === "value" ? state.value : undefined;
  if (answer?.outcome !== "answered" || answer.value !== true)
    return refusal(
      "The owner did not confirm the merge. Do not ask again unless they tell you to.",
    );
  return undefined;
}

async function merge(
  args: { action: "merge" | "schedule"; at?: string | undefined },
  caller: number,
  ops: AdminOps,
): Promise<string> {
  const now = args.action === "merge";
  const { id: work } = await ops.host.work.recordWork({
    title: now ? "Merge dev" : `Merge dev at ${args.at?.trim()}`,
    owner: "athena",
    requestedBy: caller,
    state: now ? "running" : "queued",
  });
  return ops.merge({ action: now ? "now" : "schedule", at: args.at, work });
}

export const adminDev = adminTool({
  name: "admin_dev",
  deferred: true,
  globalOnly: true,
  label: "Workstation's development",
  summary:
    "Workstation's own development: where it stands, start or stop Workstation Dev, merge the dev branch into the main branch now or at a set time, and ask you to update what you run or to release a stable version.",
  description:
    "Workstation's development: status says whether there is a dev worktree (a checkout beside Workstation's folder on dev, made only by a project with Dev worktree on) and where it stands; without one, development happens in Workstation's development folder. The Workstation the owner runs is a copy apart from both, which agents can only read. sync brings the main branch's new commits into the dev worktree (only when nothing is uncommitted). start runs Workstation Dev, a second Workstation beside theirs, live from the dev worktree or else the development folder, at http://dev.localhost:5174: a saved file counts at once, also in Core. Use it to look at a change yourself, with the browser tool, and to let the owner try one before it is in what they run. Its data is its own and made up, and it answers from the built-in model; it takes some minutes the first time, and one that runs already goes on. stop ends it, for the owner too: they start it themselves as well, so stop only one that you started. update asks the owner, on a card, to move the Workstation they run to finished, committed and checked work: the newest on the main branch, or `commit`, such as dev. This tool never makes a dev worktree.\n\nmerge brings the dev branch into the main branch: in a temporary worktree, after the checks, and through a pull request when main has a remote. With update: true, the owner gets one card for the merge and for moving what they run to it, and their yes does both. Ask for that when finished, committed and checked work is on dev; it needs no request of theirs first. Without it what they run does not change. Core tells you here how it went. A merge alone: use it only when the owner asks for a merge, in this turn's message or in the request whose result this turn follows up; with neither in hand, merge and schedule ask them to confirm on a card first. schedule merges at `at`. scheduled shows scheduled merges and the last outcomes; cancel takes the timer's name from there.\n\nrelease publishes a stable version, which everyone on Stable then gets. Use it only when the owner says that the newest dev version proved itself. First make it on dev, where nothing newer than that dev version may be: `git fetch --tags`, then `node apps/core/src/cli/raise-version.ts stable`. The notes decide its number. Write its part of CHANGELOG.md anew, short and in plain words for the people who use Workstation, and commit all of it. Then release shows the owner that text on a card, always, and their yes merges it; GitHub publishes it. Every merge into the main branch that has new notes makes a dev version by itself; release makes none.",
  parameters: obj({
    action: oneOf([
      "status",
      "sync",
      "start",
      "stop",
      "update",
      "merge",
      "schedule",
      "scheduled",
      "cancel",
      "release",
    ]),
    commit: opt(str({ description: "update: a commit or branch." })),
    update: opt(
      bool({
        description: "merge: update what the owner runs to the merge as well.",
      }),
    ),
    changed: opt(
      str({ description: `update, or merge with update: ${CHANGED}` }),
    ),
    at: opt(str({ description: "schedule: local time, YYYY-MM-DD HH:MM." })),
    unit: opt(str({ description: "cancel: the timer's name from scheduled." })),
  }),
  replay: "unsafe",
  first: async (args, ops, api, context) => {
    const { action } = args;
    if (action === "update")
      return askUpdate(args.commit, args.changed, ops, api, context);
    if (action === "release") return askRelease(ops, api, context);
    if (action === "merge" || action === "schedule")
      return beforeMerge({ ...args, action }, ops, api, context);
    return undefined;
  },
  act: async (args, w, ops) => {
    const { action } = args;
    switch (action) {
      case "update":
      case "release":
        throw new Error("It was asked already.");
      case "merge":
      case "schedule":
        return merge({ action, at: args.at }, w.caller, ops);
      case "scheduled":
        return ops.merge({ action: "list" });
      case "cancel":
        return ops.merge({ action, unit: args.unit });
      default:
        return ops.dev(action);
    }
  },
});
