// Creating, renaming and deleting conversations, sections and projects.

import {
  type CreateProject,
  PROJECT_ICONS,
  type Project,
  ProjectColor,
  ProjectIcon,
} from "@workstation/protocol";
import { inBackground } from "../../../base/shared/in-background.ts";
import type { AdminOps } from "./ops.ts";
import { folderToAdd } from "./project-folder.ts";
import {
  conversationFor,
  plural,
  projectFor,
  sectionFor,
  type Where,
} from "./scope.ts";
import type { ToolApi, ToolContext, ToolResult } from "./tool.ts";

type Kind = "conversation" | "section" | "project";

export async function renameItem(
  args: { kind: Kind; id: string; name: string },
  w: Where,
  ops: AdminOps,
): Promise<string> {
  const name = args.name.trim();
  if (name === "") throw new Error("Give it a name.");
  if (args.kind === "conversation") {
    const found = conversationFor(w, args.id);
    await ops.host.conversations.updateConversation(found.id, {
      title: name,
    });
    return `Renamed conversation ${found.id} from "${found.title}" to "${name}".`;
  }
  if (args.kind === "section") {
    const found = sectionFor(w, args.id);
    await ops.host.projects.updateSection(found.id, { name });
    return `Renamed section "${found.name}" to "${name}".`;
  }
  const found = projectFor(w, args.id);
  await ops.host.projects.updateProject(found.id, { name });
  return `Renamed project "${found.name}" to "${name}".`;
}

export async function deleteItem(
  args: { kind: Kind; id: string },
  w: Where,
  ops: AdminOps,
): Promise<string> {
  const { workspace } = w;
  if (args.kind === "conversation") {
    const trimmed = args.id.trim();
    if (
      w.scope.kind === "global" &&
      (trimmed === "self" ||
        trimmed === "coordinator" ||
        Number(trimmed) === workspace.coordinator)
    ) {
      setTimeout(
        () =>
          inBackground(
            ops.host.coordinators.clearCoordinator(),
            ops.host.env.log,
            "clear the coordinator conversation",
          ),
        0,
      );
      return "Clearing the coordinator conversation now.";
    }
    const found = conversationFor(w, args.id);
    await ops.host.conversations.deleteConversation(found.id);
    return `Deleted conversation ${found.id} "${found.title}". It is gone from every list.`;
  }
  if (args.kind === "section") {
    const found = sectionFor(w, args.id);
    const inside = workspace.conversations.filter(
      (item) => item.sectionId === found.id && item.coordinatorOf === undefined,
    );
    const others = workspace.sections.filter(
      (item) => item.projectId === found.projectId,
    );
    if (others.length <= 1)
      throw new Error("A project keeps at least one section.");
    await ops.host.projects.deleteSection(found.id);
    return `Deleted section "${found.name}" and its ${plural(inside.length, "conversation")}${inside.length === 0 ? "" : `: ${inside.map((item) => `"${item.title}"`).join(", ")}`}.`;
  }
  if (w.scope.kind === "project")
    throw new Error("A project coordinator cannot delete its project.");
  const found = projectFor(w, args.id);
  const sections = workspace.sections.filter(
    (item) => item.projectId === found.id,
  );
  const ids = new Set(sections.map((item) => item.id));
  const inside = workspace.conversations.filter(
    (item) => item.sectionId !== undefined && ids.has(item.sectionId),
  );
  await ops.host.projects.deleteProject(found.id);
  return `Deleted project "${found.name}", its ${plural(sections.length, "section")} and ${plural(inside.length, "conversation")}. Its folders (${found.folders.join(", ")}) were left alone.`;
}

export const ICON_HINT = `Project icon: one of ${PROJECT_ICONS.join(", ")}, or emoji:<emoji> (e.g. "emoji:🚀").`;

export const COLOR_HINT = `Project color: one of ${ProjectColor.options.join(", ")}.`;

export function parseIcon(raw: string): Project["icon"] {
  const normalized = raw.trim();
  const parsed = ProjectIcon.safeParse(normalized);
  if (!parsed.success) throw new Error(`Invalid icon "${raw}". ${ICON_HINT}`);
  return parsed.data;
}

export function parseColor(raw: string): Project["color"] {
  const normalized = raw.trim().toLowerCase();
  const parsed = ProjectColor.safeParse(normalized);
  if (!parsed.success) throw new Error(`Invalid color "${raw}". ${COLOR_HINT}`);
  return parsed.data;
}

type Create = {
  kind: "project" | "section";
  name: string;
  folder?: string | undefined;
  project?: string | undefined;
  icon?: string | undefined;
  color?: string | undefined;
  makeFolder?: boolean | undefined;
};

export async function createItem(
  args: Create,
  w: Where,
  ops: AdminOps,
  api: ToolApi,
  context: ToolContext,
): Promise<string | ToolResult> {
  const name = args.name.trim();
  if (args.kind === "project") {
    if (w.scope.kind === "project")
      throw new Error("A project coordinator cannot create projects.");
    if (args.folder === undefined) throw new Error("A project needs a folder.");
    const input: CreateProject = { name, folders: [] };
    if (args.icon !== undefined) input.icon = parseIcon(args.icon);
    if (args.color !== undefined) input.color = parseColor(args.color);
    const folder = await folderToAdd(
      { folder: args.folder, project: name, make: args.makeFolder === true },
      ops,
      api,
      context,
    );
    if (typeof folder !== "string") return folder;
    input.folders = [folder];
    const made = await ops.host.projects.createProject(input, {
      agreed: folder,
    });
    return `Created project "${made.name}" (${made.id}) with icon ${made.icon} (${made.color}) at ${made.folders.join(", ")}.`;
  }
  const project = projectFor(w, args.project);
  const made = await ops.host.projects.createSection(project.id, { name });
  return `Created section "${made.name}" in project "${project.name}".`;
}
