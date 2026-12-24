// Creating, renaming and deleting conversations, sections and projects.

import {
  type CreateProject,
  PROJECT_ICONS,
  type Project,
  ProjectColor,
  ProjectIcon,
} from "@workstation/protocol";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { folderToAdd } from "./project-folder.ts";
import { conversationFor, plural, projectFor, sectionFor } from "./scope.ts";
import { adminTool } from "./tool.ts";

const KINDS = ["conversation", "section", "project"] as const;

export const adminRename = adminTool({
  name: "admin_rename",
  deferred: true,
  label: "Rename",
  summary: "Rename a conversation, section or project.",
  description:
    "Rename a conversation, a section or a project. Give the id from admin_list.",
  parameters: obj({
    kind: oneOf([...KINDS]),
    id: str({
      description:
        "The conversation's number, or the section's or project's id.",
    }),
    name: str({ description: "The new name." }),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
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
  },
});

export const adminDelete = adminTool({
  name: "admin_delete",
  deferred: true,
  label: "Delete",
  summary: "Delete a conversation, section or project.",
  description:
    "Delete a conversation, a section (with its conversations) or a project (with its sections and conversations; its folders are left alone). It cannot be undone. Delete only what the person named; if what they said could mean several, list them and ask which. A project coordinator cannot delete its own project.",
  parameters: obj({
    kind: oneOf([...KINDS]),
    id: str({
      description:
        "The conversation's number, or the section's or project's id.",
    }),
  }),
  // A rerun would find it gone and say so.
  replay: "safe",
  act: async (args, w, ops) => {
    const { workspace } = w;
    if (args.kind === "conversation") {
      const trimmed = args.id.trim();
      if (
        w.scope.kind === "global" &&
        (trimmed === "self" ||
          trimmed === "coordinator" ||
          Number(trimmed) === workspace.coordinator)
      ) {
        setTimeout(() => void ops.host.coordinators.clearCoordinator(), 0);
        return "Clearing the coordinator conversation now.";
      }
      const found = conversationFor(w, args.id);
      await ops.host.conversations.deleteConversation(found.id);
      return `Deleted conversation ${found.id} "${found.title}". It is gone from every list.`;
    }
    if (args.kind === "section") {
      const found = sectionFor(w, args.id);
      const inside = workspace.conversations.filter(
        (item) =>
          item.sectionId === found.id && item.coordinatorOf === undefined,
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
  },
});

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

export const adminCreate = adminTool({
  name: "admin_create",
  label: "Create",
  summary: "Create a project or section.",
  description:
    "Create a project (only the global coordinator: give a name and the folder's full path, which the person says yes to on a card; optionally set icon and color) or a section (give a name; the global coordinator also names the project).",
  parameters: obj({
    kind: oneOf(["project", "section"]),
    name: str({ description: "The new name." }),
    folder: opt(
      str({ description: "A project's folder, a full path on this machine." }),
    ),
    project: opt(str({ description: "A section's project: its id or name." })),
    icon: opt(str({ description: ICON_HINT })),
    color: opt(str({ description: COLOR_HINT })),
    makeFolder: opt(
      bool({
        description:
          "For a project: create the folder first. Only allowed inside one of the workspace folders the owner gave the global coordinator.",
      }),
    ),
  }),
  replay: "unsafe",
  act: async (args, w, ops, api, context) => {
    const name = args.name.trim();
    if (args.kind === "project") {
      if (w.scope.kind === "project")
        throw new Error("A project coordinator cannot create projects.");
      if (args.folder === undefined)
        throw new Error("A project needs a folder.");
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
  },
});
