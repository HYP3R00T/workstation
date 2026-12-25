// The coordinators' notes, and the changes to them that wait for the owner.

import type { LearnedChange, Proposal } from "@workstation/protocol";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { plural, scopeId } from "./scope.ts";
import { adminTool } from "./tool.ts";

export const adminRemember = adminTool({
  name: "admin_remember",
  label: "Remember",
  summary: "Keep a note the coordinator reads next time.",
  description:
    "Keep a short note for next time: a preference the owner stated, a decision, where something lives. It is in your instructions from your next answer, and the owner can see and edit it. Never store secrets, and keep what is private about the owner out of a project's notes.",
  parameters: obj({
    text: str({ description: "The note, one or two sentences." }),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    const text = args.text.trim();
    if (text === "") throw new Error("Write the note.");
    if (text.length > 2000)
      throw new Error("Keep a note under 2000 characters.");
    const note = await ops.host.notes.remember(scopeId(w), text, w.caller);
    return `Noted [${note.id}].`;
  },
});

export const adminForget = adminTool({
  name: "admin_forget",
  deferred: true,
  label: "Forget",
  summary: "Drop one of the coordinator's notes.",
  description: "Drop one of your notes by its id, as your notes list it.",
  parameters: obj({
    id: str({ description: "The note's id, such as 3f9a1c2e." }),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    await ops.host.notes.forget(
      args.id.trim().replace(/^\[|\]$/g, ""),
      scopeId(w),
    );
    return `Forgot [${args.id}].`;
  },
});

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
