// The changes to notes, skills and instructions that wait for the owner.

import type { LearnedChange, Proposal } from "@workstation/protocol";
import { bool, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import { plural } from "./scope.ts";
import { adminTool } from "./tool.ts";

/** One proposal on a line or two, for the model. */
function proposalLine(
  item: Proposal,
  effect?: LearnedChange["effect"],
): string {
  const { note, edit } = item;
  const what =
    edit === undefined
      ? `${note?.action} note (${note?.scope}): ${note?.text}`
      : `${edit.before === undefined ? "add to" : "change"} ${edit.kind} ${edit.name}: ${edit.after.slice(0, 600)}`;
  return `[proposal:${item.id}] ${item.state}: ${what}\n  Why: ${item.reason}${item.error === undefined ? "" : `\n  Failed: ${item.error}`}${effect === undefined ? "" : `\n  Came up ${plural(effect.before, "time")} before it, ${effect.since} since, over ${plural(effect.days, "day")} each.`}`;
}

export const adminReview = adminTool({
  name: "admin_review",
  deferred: true,
  globalOnly: true,
  label: "Review and proposals",
  summary:
    "Review notes or past work, list the changes proposed for the owner to approve, and undo a learned one when they ask.",
  description:
    "Proposals wait for the owner's approval in the Inbox; you cannot approve one. memory: a small model reads what was said since the last review and proposes notes to keep or drop. work: it reads past work, corrections and failures, and proposes changes to skills, personas and instructions. list: the proposals that wait; with `all`, also what became of the others, and for a learned change how often its reason came up before and since. undo: takes back one learned change (`id`, one that list shows as applied), only when the owner asked for that in the message you are answering; when more than one could be meant, ask which. It stays in the list as reverted. The owner sets how often work is reviewed in Preferences, Conversations.",
  parameters: obj({
    action: oneOf(["memory", "work", "list", "undo"] as const),
    all: opt(bool({ description: "With list, include decided ones." })),
    id: opt(str({ description: "With undo, the proposal's id." })),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    if (args.action === "undo") {
      const id = (args.id ?? "").trim().replace(/^\[?(proposal:)?|\]$/g, "");
      return `Undone.\n${proposalLine(await ops.host.proposals.undoLearned(id, w.caller))}`;
    }
    if (args.action !== "list") {
      const made =
        args.action === "memory"
          ? await ops.host.review.reviewMemory()
          : await ops.host.workReview.review();
      return made.length === 0
        ? "The review proposed nothing new."
        : `The review proposed ${plural(made.length, "change")}, waiting for the owner in the Inbox:\n${made.map((item) => proposalLine(item)).join("\n")}`;
    }
    const list = ops
      .proposals()
      .filter((item) => args.all === true || item.state === "pending");
    const effects = new Map(
      args.all === true
        ? (await ops.host.workReview.learning()).learned.map(
            ({ proposal, effect }) => [proposal.id, effect] as const,
          )
        : [],
    );
    return list.length === 0
      ? "No proposals."
      : list
          .slice(0, 40)
          .map((item) => proposalLine(item, effects.get(item.id)))
          .join("\n");
  },
});
