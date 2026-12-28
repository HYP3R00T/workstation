// Old conversations nobody needs, as admin_organize lists, archives and deletes them.

import type { ConversationInfo } from "@workstation/protocol";
import type { AdminOps } from "./ops.ts";
import { plural, projectFor, projectOfSection, type Where } from "./scope.ts";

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

type Cleanup = {
  action: "list_old" | "archive" | "delete";
  olderThanDays: number;
  project?: string | undefined;
  archived?: "include" | "only" | "exclude" | undefined;
  ids?: readonly number[] | undefined;
};

export async function cleanUp(
  args: Cleanup,
  w: Where,
  ops: AdminOps,
): Promise<string> {
  const archived =
    args.archived ?? (args.action === "archive" ? "exclude" : "include");
  let found = oldConversations(
    w,
    args.olderThanDays,
    args.project,
    archived,
    Date.now(),
  );
  if (args.action === "list_old") {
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
      'List them first (action "list_old"), show the owner, then pass their ids.',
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
}
