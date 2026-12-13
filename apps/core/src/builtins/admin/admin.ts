// Admin tools: a coordinator changes the running Workstation instance (conversations, projects, sections), never its
// source code. One set of operations with a scope the server decides from who is calling: the global coordinator
// (Athena) acts on everything, a project's coordinator only inside its project, and no other conversation is offered
// the tools at all. The scope is checked here on every call, not by anything the model is told, so a project
// coordinator that names another project's conversation is refused. The design note is
// docs/discovery/agents-personas-and-project-coordinator.md, section 4.8.

import type {
  ConversationInfo,
  CreateProject,
  CreateSection,
  Project,
  Section,
  UpdateConversation,
  UpdateProject,
  UpdateSection,
  Workspace,
} from "@workstation/protocol";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../engine/durable.ts";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";

export const ADMIN_TOOLS = [
  "admin_list",
  "admin_rename",
  "admin_delete",
  "admin_create",
  "admin_update_project",
] as const;

export const isAdminTool = (name: string): boolean =>
  (ADMIN_TOOLS as readonly string[]).includes(name);

/** Who is calling: the global coordinator, a project's coordinator, or something that may not use admin tools. */
export type AdminScope =
  | { kind: "global" }
  | { kind: "project"; projectId: string }
  | undefined;

/** What the host lends the tools: the workspace as it is, who the caller is, and the operations it already has. */
export type AdminOps = {
  workspace(): Workspace;
  scopeOf(conversationId: number): AdminScope;
  updateConversation(id: number, patch: UpdateConversation): Promise<unknown>;
  deleteConversation(id: number): Promise<void>;
  createProject(input: CreateProject): Promise<Project>;
  updateProject(id: string, patch: UpdateProject): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  createSection(projectId: string, input: CreateSection): Promise<Section>;
  updateSection(id: string, patch: UpdateSection): Promise<Section>;
  deleteSection(id: string): Promise<void>;
  /** Makes a folder, only inside a folder the owner gave the global coordinator; returns its full path. */
  makeFolder(path: string): Promise<string>;
};

/** Core sets this when it starts. */
export const admin: { ops: AdminOps | undefined } = { ops: undefined };

/** A refusal the model can read; it is returned, never thrown. */
class Refused extends Error {}

const OUTSIDE = "That is outside this coordinator's project.";

type Where = {
  workspace: Workspace;
  scope: NonNullable<AdminScope>;
  caller: number;
};

function projectOfSection(w: Where, sectionId: string | undefined) {
  return w.workspace.sections.find((item) => item.id === sectionId)?.projectId;
}

/** The conversation, if this scope may touch it. A coordinator is never a target of rename or delete. */
export function conversationFor(w: Where, raw: string): ConversationInfo {
  const found = w.workspace.conversations.find(
    (item) => String(item.id) === raw.trim(),
  );
  if (found === undefined) throw new Refused(`No conversation ${raw}.`);
  if (found.id === w.caller)
    throw new Refused("A coordinator cannot change itself.");
  if (found.id === w.workspace.coordinator || found.coordinatorOf !== undefined)
    throw new Refused("A coordinator can only be cleared by the owner.");
  if (
    w.scope.kind === "project" &&
    projectOfSection(w, found.sectionId) !== w.scope.projectId
  )
    throw new Refused(OUTSIDE);
  return found;
}

export function sectionFor(w: Where, raw: string): Section {
  const found = w.workspace.sections.find((item) => item.id === raw.trim());
  if (found === undefined) throw new Refused(`No section ${raw}.`);
  if (w.scope.kind === "project" && found.projectId !== w.scope.projectId)
    throw new Refused(OUTSIDE);
  return found;
}

export function projectFor(w: Where, raw: string | undefined): Project {
  const id =
    w.scope.kind === "project" ? (raw ?? w.scope.projectId) : (raw ?? "");
  const found = w.workspace.projects.find(
    (item) => item.id === id.trim() || item.name === id.trim(),
  );
  if (found === undefined)
    throw new Refused(
      raw === undefined
        ? "Name the project."
        : `No project ${raw}. Use admin_list kind "projects".`,
    );
  if (w.scope.kind === "project" && found.id !== w.scope.projectId)
    throw new Refused(OUTSIDE);
  return found;
}

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
  isError: true as const,
});

async function run(
  conversationId: number,
  act: (w: Where, ops: AdminOps) => Promise<string> | string,
): Promise<ToolExecutionResult<never>> {
  const ops = admin.ops;
  const scope = ops?.scopeOf(conversationId);
  if (ops === undefined || scope === undefined)
    return refusal("Admin tools are only for a coordinator.");
  try {
    return text(
      await act(
        { workspace: ops.workspace(), scope, caller: conversationId },
        ops,
      ),
    );
  } catch (error) {
    if (error instanceof Refused) return refusal(error.message);
    return refusal(
      error instanceof Error ? error.message : "That did not work.",
    );
  }
}

const KINDS = ["conversation", "section", "project"] as const;

export const adminList = defineTool({
  name: "admin_list",
  description:
    "List what exists in this Workstation instance that you may manage: conversations (with their ids, titles and project), sections, or projects. A project coordinator sees only its own project.",
  parameters: obj({
    kind: oneOf(["conversations", "sections", "projects"]),
  }),
  replay: "safe",
  execute: (args, api) =>
    run(api.conversationId, (w) => {
      const { workspace, scope } = w;
      const mine = (projectId: string | undefined) =>
        scope.kind === "global" || projectId === scope.projectId;
      if (args.kind === "projects")
        return (
          workspace.projects
            .filter((item) => mine(item.id))
            .map(
              (item) =>
                `${item.id}  ${item.name}  folders: ${item.folders.join(", ")}`,
            )
            .join("\n") || "No projects."
        );
      if (args.kind === "sections")
        return (
          workspace.sections
            .filter((item) => mine(item.projectId))
            .map(
              (item) => `${item.id}  ${item.name}  (project ${item.projectId})`,
            )
            .join("\n") || "No sections."
        );
      return (
        workspace.conversations
          .filter(
            (item) =>
              item.coordinatorOf === undefined &&
              item.id !== workspace.coordinator &&
              item.id !== w.caller &&
              mine(projectOfSection(w, item.sectionId)),
          )
          .map((item) => {
            const section = workspace.sections.find(
              (s) => s.id === item.sectionId,
            );
            const project = workspace.projects.find(
              (p) => p.id === section?.projectId,
            );
            return `${item.id}  ${item.title}  (${project === undefined ? "no project" : `project ${project.name}, section ${section?.name}`})`;
          })
          .join("\n") || "No conversations."
      );
    }),
});

export const adminRename = defineTool({
  name: "admin_rename",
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
  execute: (args, api) =>
    run(api.conversationId, async (w, ops) => {
      const name = args.name.trim();
      if (name === "") throw new Refused("Give it a name.");
      if (args.kind === "conversation") {
        const found = conversationFor(w, args.id);
        await ops.updateConversation(found.id, { title: name });
        return `Renamed conversation ${found.id} from "${found.title}" to "${name}".`;
      }
      if (args.kind === "section") {
        const found = sectionFor(w, args.id);
        await ops.updateSection(found.id, { name });
        return `Renamed section "${found.name}" to "${name}".`;
      }
      const found = projectFor(w, args.id);
      await ops.updateProject(found.id, { name });
      return `Renamed project "${found.name}" to "${name}".`;
    }),
});

export const adminDelete = defineTool({
  name: "admin_delete",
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
  execute: (args, api) =>
    run(api.conversationId, async (w, ops) => {
      const { workspace } = w;
      if (args.kind === "conversation") {
        const found = conversationFor(w, args.id);
        await ops.deleteConversation(found.id);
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
          throw new Refused("A project keeps at least one section.");
        await ops.deleteSection(found.id);
        return `Deleted section "${found.name}" and its ${inside.length} conversation${inside.length === 1 ? "" : "s"}${inside.length === 0 ? "" : `: ${inside.map((item) => `"${item.title}"`).join(", ")}`}.`;
      }
      if (w.scope.kind === "project")
        throw new Refused("A project coordinator cannot delete its project.");
      const found = projectFor(w, args.id);
      const sections = workspace.sections.filter(
        (item) => item.projectId === found.id,
      );
      const ids = new Set(sections.map((item) => item.id));
      const inside = workspace.conversations.filter(
        (item) => item.sectionId !== undefined && ids.has(item.sectionId),
      );
      await ops.deleteProject(found.id);
      return `Deleted project "${found.name}", its ${sections.length} section${sections.length === 1 ? "" : "s"} and ${inside.length} conversation${inside.length === 1 ? "" : "s"}. Its folders (${found.folders.join(", ")}) were left alone.`;
    }),
});

export const adminCreate = defineTool({
  name: "admin_create",
  description:
    "Create a project (only the global coordinator: give a name and the folder's full path) or a section (give a name; the global coordinator also names the project).",
  parameters: obj({
    kind: oneOf(["project", "section"]),
    name: str({ description: "The new name." }),
    folder: opt(
      str({ description: "A project's folder, a full path on this machine." }),
    ),
    project: opt(str({ description: "A section's project: its id or name." })),
    makeFolder: opt(
      bool({
        description:
          "For a project: create the folder first. Only allowed inside one of the workspace folders the owner gave the global coordinator.",
      }),
    ),
  }),
  replay: "unsafe",
  execute: (args, api) =>
    run(api.conversationId, async (w, ops) => {
      const name = args.name.trim();
      if (args.kind === "project") {
        if (w.scope.kind === "project")
          throw new Refused("A project coordinator cannot create projects.");
        if (args.folder === undefined)
          throw new Refused("A project needs a folder.");
        const folder =
          args.makeFolder === true
            ? await ops.makeFolder(args.folder)
            : args.folder;
        const made = await ops.createProject({ name, folders: [folder] });
        return `Created project "${made.name}" (${made.id}) at ${made.folders.join(", ")}.`;
      }
      const project = projectFor(w, args.project);
      const made = await ops.createSection(project.id, { name });
      return `Created section "${made.name}" in project "${project.name}".`;
    }),
});

export const adminUpdateProject = defineTool({
  name: "admin_update_project",
  description:
    "Change a project's instructions, or (only the global coordinator) add or remove one of its folders. A project coordinator changes its own project.",
  parameters: obj({
    project: opt(
      str({
        description:
          "The project's id or name; a project coordinator may leave it out.",
      }),
    ),
    instructions: opt(
      str({
        description: "The project's new instructions; empty removes them.",
      }),
    ),
    addFolder: opt(str({ description: "A folder to add, a full path." })),
    removeFolder: opt(str({ description: "A folder to remove." })),
  }),
  replay: "safe",
  execute: (args, api) =>
    run(api.conversationId, async (w, ops) => {
      const found = projectFor(w, args.project);
      const patch: UpdateProject = {};
      const done: string[] = [];
      if (args.instructions !== undefined) {
        patch.instructions = args.instructions;
        done.push("instructions changed");
      }
      if (args.addFolder !== undefined || args.removeFolder !== undefined) {
        if (w.scope.kind === "project")
          throw new Refused(
            "A project coordinator cannot change the project's folders.",
          );
        const folders = found.folders.filter(
          (item) => item !== args.removeFolder,
        );
        if (args.addFolder !== undefined && !folders.includes(args.addFolder))
          folders.push(args.addFolder);
        if (folders.length === 0)
          throw new Refused("A project keeps at least one folder.");
        patch.folders = folders;
        done.push(`folders now ${folders.join(", ")}`);
      }
      if (done.length === 0) throw new Refused("Nothing to change.");
      await ops.updateProject(found.id, patch);
      return `Project "${found.name}": ${done.join("; ")}.`;
    }),
});

export const adminTools = [
  adminList,
  adminRename,
  adminDelete,
  adminCreate,
  adminUpdateProject,
] as const;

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
    tools: [
      {
        name: "admin_list",
        label: "List",
        description: "List conversations, sections or projects.",
        enabledByDefault: false,
      },
      {
        name: "admin_rename",
        label: "Rename",
        description: "Rename a conversation, section or project.",
        enabledByDefault: false,
      },
      {
        name: "admin_delete",
        label: "Delete",
        description: "Delete a conversation, section or project.",
        enabledByDefault: false,
      },
      {
        name: "admin_create",
        label: "Create",
        description: "Create a project or section.",
        enabledByDefault: false,
      },
      {
        name: "admin_update_project",
        label: "Update project",
        description: "Change a project's instructions or folders.",
        enabledByDefault: false,
      },
    ],
    extension: defineExtension({
      name: "workstation-admin",
      tools: [...adminTools],
    }),
    registrations: [...adminTools],
  };
}
