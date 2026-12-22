// The coordinators' notes, and the changes to them that wait for the owner.

import type { Proposal } from "@workstation/protocol";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { plural, scopeId } from "./scope.ts";
import { adminTool } from "./tool.ts";

export const adminRemember = adminTool({
  name: "admin_remember",
  label: "Remember",
  summary: "Keep a note the coordinator reads next time.",
  description:
    "Keep a short note for next time: a preference the owner stated, a decision, where something lives. It is in your instructions from your next answer, and the owner can see and edit it. Never store secrets.",
  parameters: obj({
    text: str({ description: "The note, one or two sentences." }),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    const text = args.text.trim();
    if (text === "") throw new Error("Write the note.");
    if (text.length > 2000)
      throw new Error("Keep a note under 2000 characters.");
    const note = await ops.host.notes.remember(scopeId(w), text);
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
function proposalLine(item: Proposal): string {
  const what = `${item.note.action} note (${item.note.scope}): ${item.note.text}`;
  return `[proposal:${item.id}] ${item.state}: ${what}\n  Why: ${item.reason}${item.error === undefined ? "" : `\n  Failed: ${item.error}`}`;
}

export const adminReview = adminTool({
  name: "admin_review",
  deferred: true,
  globalOnly: true,
  label: "Review and proposals",
  summary:
    "Run the memory review, and list the changes proposed for the owner to approve.",
  description:
    "Proposals: notes to keep or drop that wait for the owner's approval in the Inbox. Action memory runs the memory review now: the owner's background model reads what was said since the last review and proposes notes to keep or drop. Action list shows the proposals and what became of them. You cannot approve a proposal: the owner does, in the Inbox. To review every night, schedule a message asking you to run it.",
  parameters: obj({
    action: oneOf(["memory", "list"] as const),
    all: opt(bool({ description: "With list, include decided ones." })),
  }),
  replay: "safe",
  act: async (args, _w, ops) => {
    if (args.action === "memory") {
      const made = await ops.host.review.reviewMemory();
      return made.length === 0
        ? "The review proposed nothing new."
        : `The review proposed ${plural(made.length, "change")}, waiting for the owner in the Inbox:\n${made.map(proposalLine).join("\n")}`;
    }
    const list = ops
      .proposals()
      .filter((item) => args.all === true || item.state === "pending");
    return list.length === 0
      ? "No proposals."
      : list.slice(0, 40).map(proposalLine).join("\n");
  },
});
