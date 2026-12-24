// admin_cleanup: old conversations nobody needs.

import type { ConversationInfo } from "@workstation/protocol";
import { arr, int, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { plural, projectFor, projectOfSection, type Where } from "./scope.ts";
import { adminTool } from "./tool.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Conversations older than `days` since their last change, in the caller's scope; coordinators never. */
function oldConversations(
  w: Where,
  days: number,
  project: string | undefined,
  archived: "include" | "only" | "exclude",
  now: number,
): ConversationInfo[] {
  const projectId =
    project === undefined ? undefined : projectFor(w, project).id;
  const cutoff = now - days * DAY_MS;
  return w.workspace.conversations.filter((item) => {
    if (item.coordinatorOf !== undefined) return false;
    if (item.id === w.workspace.coordinator || item.id === w.caller)
      return false;
    if (item.busy) return false;
    if (item.updatedAt > cutoff) return false;
    if (archived === "only" && item.archived !== true) return false;
    if (archived === "exclude" && item.archived === true) return false;
    const owner = projectOfSection(w, item.sectionId);
    if (w.scope.kind === "project" && owner !== w.scope.projectId) return false;
    if (projectId !== undefined && owner !== projectId) return false;
    return true;
  });
}

const CLEANUP_LIMIT = 200;

export const adminCleanup = adminTool({
  name: "admin_cleanup",
  card: {
    use: "The person asks to tidy up old conversations.",
    avoid: "Deleting one thing they named: admin_delete.",
    with: ["admin_list"],
  },
  deferred: true,
  label: "Clean up",
  summary:
    "Find old conversations by age and project, and archive or delete them, asking before deleting.",
  description:
    'Find conversations nobody touched for a while, then archive or delete them. Always run action "list" first and tell the owner how many there are (and which, when few). Archive only when they asked to. Before "delete", ask the owner with ask_human, naming the count, and delete only on a yes: it cannot be undone (archived ones can be restored). Pass the ids you listed, so nothing changed in between gets caught. Coordinators and conversations still answering are never included.',
  parameters: obj({
    action: oneOf(["list", "archive", "delete"]),
    olderThanDays: int({
      minimum: 0,
      maximum: 3650,
      description: "Not changed for at least this many days.",
    }),
    project: opt(
      str({
        description:
          "Only this project (its id or name). Without it, every project and the conversations in none.",
      }),
    ),
    archived: opt(
      oneOf(["include", "only", "exclude"], {
        description:
          'Archived conversations: "include" (the default for list and delete), "only", or "exclude" (the default for archive).',
      }),
    ),
    ids: opt(
      arr(int({ minimum: 1 }), {
        description:
          "For archive and delete: the conversation numbers from the list you showed the owner. Only those that still match are changed.",
      }),
    ),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    const archived =
      args.archived ?? (args.action === "archive" ? "exclude" : "include");
    let found = oldConversations(
      w,
      args.olderThanDays,
      args.project,
      archived,
      Date.now(),
    );
    if (args.action === "list") {
      if (found.length === 0)
        return `No conversations untouched for ${args.olderThanDays} days or more.`;
      const lines = found
        .slice(0, CLEANUP_LIMIT)
        .map((item) => {
          const project = w.workspace.projects.find(
            (p) => p.id === projectOfSection(w, item.sectionId),
          );
          const age = Math.floor((Date.now() - item.updatedAt) / DAY_MS);
          return `${item.id}  ${item.title}  (${project?.name ?? "no project"}, ${age} days${item.archived === true ? ", archived" : ""})`;
        })
        .join("\n");
      const more =
        found.length > CLEANUP_LIMIT
          ? `\n…and ${found.length - CLEANUP_LIMIT} more.`
          : "";
      return `${plural(found.length, "conversation")} untouched for ${args.olderThanDays} days or more:\n${lines}${more}`;
    }
    if (args.ids === undefined || args.ids.length === 0)
      throw new Error(
        'List them first (action "list"), show the owner, then pass their ids.',
      );
    const wanted = new Set(args.ids);
    found = found.filter((item) => wanted.has(item.id));
    if (found.length === 0)
      throw new Error("None of those still match; list them again.");
    const done: number[] = [];
    for (const item of found) {
      if (args.action === "archive") {
        if (item.archived === true) continue;
        await ops.host.conversations.updateConversation(item.id, {
          archived: true,
        });
      } else await ops.host.conversations.deleteConversation(item.id);
      done.push(item.id);
    }
    const verb = args.action === "archive" ? "Archived" : "Deleted";
    const skipped = args.ids.length - done.length;
    return `${verb} ${plural(done.length, "conversation")}${done.length === 0 ? "" : `: ${done.join(", ")}`}.${skipped > 0 ? ` ${skipped} no longer matched or were already done, and were left alone.` : ""}`;
  },
});
