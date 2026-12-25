// Admin tools: a coordinator changes the running Workstation instance (conversations, projects, sections), never its
// source code. One set of operations with a scope the server decides from who is calling: the global coordinator
// (Athena) acts on everything, a project's coordinator only inside its project, and no other conversation is offered
// the tools at all. The scope is checked here on every call, not by anything the model is told, so a project
// coordinator that names another project's conversation is refused. The design note is
// docs/designs/agents.md

import {
  defineExtension,
  type ToolRegistration,
} from "../../engine/durable.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { adminCleanup } from "./cleanup.ts";
import { adminUpdateCoordinator } from "./coordinator.ts";
import { adminDelegate } from "./delegate.ts";
import { adminDev, adminMerge } from "./dev.ts";
import { adminCreate, adminDelete, adminRename } from "./items.ts";
import { adminList } from "./list.ts";
import { adminForget, adminRemember, adminReview } from "./notes.ts";
import { adminOpen } from "./open.ts";
import { adminUpdateProject } from "./project.ts";
import { adminQuestions } from "./questions.ts";
import { adminRelease } from "./release.ts";
import { adminGetSettings, adminSetSetting } from "./settings.ts";
import { LISTED } from "./tool.ts";
import { adminUsage } from "./usage.ts";
import { adminWork } from "./work.ts";

export const adminTools: readonly ToolRegistration[] = [
  adminList,
  adminRename,
  adminDelete,
  adminCreate,
  adminUpdateProject,
  adminGetSettings,
  adminSetSetting,
  adminDelegate,
  adminUpdateCoordinator,
  adminRemember,
  adminForget,
  adminOpen,
  adminCleanup,
  adminUsage,
  adminQuestions,
  adminWork,
  adminReview,
  adminDev,
  adminMerge,
  adminRelease,
];

export const ADMIN_TOOLS = adminTools.map((tool) => tool.name);

export const isAdminTool = (name: string): boolean =>
  ADMIN_TOOLS.includes(name);

/** Off by default and never offered to an ordinary conversation: the host switches it on for the coordinators only. */
export function adminGroup(): ToolGroupEntry {
  return {
    id: "admin",
    name: "Manage Workstation",
    description:
      "Change this running Workstation: list, rename and delete conversations, sections and projects, create projects and sections. For coordinators only: the global one manages everything, a project's only its own project.",
    kind: "builtin",
    needsFolder: false,
    scope: "coordinators",
    tools: ADMIN_TOOLS.flatMap((name) => LISTED.get(name) ?? []),
    extension: defineExtension({
      name: "workstation-admin",
      tools: [...adminTools],
    }),
    registrations: [...adminTools],
  };
}
