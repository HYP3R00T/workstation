// What a call may touch: everything for the global coordinator, one project for that project's coordinator.

import type {
  ConversationInfo,
  Project,
  Section,
  Workspace,
} from "@workstation/protocol";
import type { AdminScope } from "./ops.ts";

const OUTSIDE = "That is outside this coordinator's project.";

export type Where = {
  workspace: Workspace;
  scope: NonNullable<AdminScope>;
  caller: number;
};

export function projectOfSection(w: Where, sectionId: string | undefined) {
  return w.workspace.sections.find((item) => item.id === sectionId)?.projectId;
}

/** The conversation, if this scope may touch it. A coordinator is never a target of rename or delete. */
export function conversationFor(w: Where, raw: string): ConversationInfo {
  const found = w.workspace.conversations.find(
    (item) => String(item.id) === raw.trim(),
  );
  if (found === undefined) throw new Error(`No conversation ${raw}.`);
  if (found.id === w.caller)
    throw new Error("A coordinator cannot change itself.");
  if (found.id === w.workspace.coordinator || found.coordinatorOf !== undefined)
    throw new Error("A coordinator can only be cleared by the owner.");
  if (
    w.scope.kind === "project" &&
    projectOfSection(w, found.sectionId) !== w.scope.projectId
  )
    throw new Error(OUTSIDE);
  return found;
}

export function sectionFor(w: Where, raw: string): Section {
  const found = w.workspace.sections.find((item) => item.id === raw.trim());
  if (found === undefined) throw new Error(`No section ${raw}.`);
  if (w.scope.kind === "project" && found.projectId !== w.scope.projectId)
    throw new Error(OUTSIDE);
  return found;
}

export function projectFor(w: Where, raw: string | undefined): Project {
  const id =
    w.scope.kind === "project" ? (raw ?? w.scope.projectId) : (raw ?? "");
  const found = w.workspace.projects.find(
    (item) => item.id === id.trim() || item.name === id.trim(),
  );
  if (found === undefined)
    throw new Error(
      raw === undefined
        ? "Name the project."
        : `No project ${raw}. Use admin_list kind "projects".`,
    );
  if (w.scope.kind === "project" && found.id !== w.scope.projectId)
    throw new Error(OUTSIDE);
  return found;
}

export const plural = (count: number, what: string): string =>
  `${count} ${what}${count === 1 ? "" : "s"}`;

export const scopeId = (w: Where): string =>
  w.scope.kind === "global" ? "global" : w.scope.projectId;
