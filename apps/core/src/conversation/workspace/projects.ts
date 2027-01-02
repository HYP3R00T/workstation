// Projects and their sections: made, changed and deleted.
import type {
  CreateProject,
  CreateSection,
  Project,
  Section,
  UpdateProject,
  UpdateSection,
} from "@workstation/protocol";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { within } from "../../safety/fence/guard.ts";
import type { Whose } from "../../safety/fence/hold.ts";
import { HostPart } from "../host/part.ts";
import { replaced, setInstructions } from "./edits.ts";
import { checkFolders } from "./folder-picker.ts";
import { GENERAL, newId } from "./workspace.ts";
import { makeProjectFolder } from "./workstation-folder.ts";

/** What went with a deleted project. */
export type GoneProject = {
  id: string;
  sections: ReadonlySet<string>;
  conversations: ReadonlySet<number>;
};

export class Projects extends HostPart {
  /** Told when a project was deleted, for what is kept outside the workspace. */
  onDeleted: (gone: GoneProject) => void = () => {};

  /**
   * A new project, with a "General" section to start in. `studio` marks it as that studio's own (apps/studios/host.ts), and
   * `agreed` is the folder the owner said yes to on a card.
   */
  createProject(
    input: CreateProject,
    { studio, agreed }: { studio?: string; agreed?: string } = {},
  ): Promise<Project> {
    return this.store.change(async (state) => {
      if (
        input.folders.length === 0 &&
        this.env.workstationFolder === undefined
      )
        throw new WorkspaceError(400, "Add a folder.");
      const folders =
        input.folders.length === 0
          ? [await makeProjectFolder(this.store.root(), input.name)]
          : await checkFolders(input.folders, agreed);
      const now = Date.now();
      const project: Project = {
        id: newId(),
        name: input.name,
        icon: input.icon ?? "folder",
        color: input.color ?? "default",
        folders,
        ...(studio === undefined ? {} : { studio }),
        createdAt: now,
      };
      const section: Section = {
        id: newId(),
        projectId: project.id,
        name: GENERAL,
        createdAt: now,
      };
      this.env.log.info(
        `created project ${project.id} at ${folders.join(", ")}`,
      );
      return {
        state: {
          ...state,
          projects: [...state.projects, project],
          sections: [...state.sections, section],
        },
        result: project,
      };
    });
  }

  updateProject(
    id: string,
    patch: UpdateProject,
    agreed?: string,
  ): Promise<Project> {
    return this.store.change(async (state) => {
      const project = { ...this.store.project(state, id) };
      if (patch.name !== undefined) project.name = patch.name;
      if (patch.folders !== undefined)
        project.folders = await checkFolders(patch.folders, agreed);
      if (patch.sandbox === true) this.host.sandboxes.check();
      if (typeof patch.computer === "string")
        this.env.computers.get(patch.computer);
      if (patch.icon !== undefined) project.icon = patch.icon;
      if (patch.color !== undefined) project.color = patch.color;
      setInstructions(project, patch.instructions);
      for (const key of [
        "review",
        "isolation",
        "parallel",
        "sandbox",
      ] as const) {
        if (patch[key] === true) project[key] = true;
        else if (patch[key] === false) delete project[key];
      }
      if (patch.network === null) delete project.network;
      else if (patch.network !== undefined) project.network = patch.network;
      if (patch.sandbox !== undefined || patch.network !== undefined)
        await this.host.sandboxes.limit(project);
      if (patch.commands !== undefined) {
        if (patch.commands.length === 0) delete project.commands;
        else project.commands = patch.commands;
      }
      if (patch.newWorktree !== undefined) {
        const { copy = [], run = "" } = patch.newWorktree;
        if (copy.length === 0 && run === "") delete project.newWorktree;
        else project.newWorktree = { copy, run };
      }
      if (patch.status !== undefined) {
        const text = patch.status.trim();
        if (text === "") delete project.status;
        else project.status = { text, at: Date.now() };
      }
      if (patch.lead !== undefined) {
        const text = patch.lead.trim();
        if (text === "") delete project.lead;
        else project.lead = text;
        await this.host.coordinatorFiles.writeLead(project.name, text);
      }
      // The project's own run choices: `null` goes back to the machine's.
      for (const key of [
        "model",
        "thinkingLevel",
        "autoCompaction",
        "startAs",
        "computer",
      ] as const) {
        const value = patch[key];
        if (value === null) delete project[key];
        else if (value !== undefined)
          (project as Record<string, unknown>)[key] = value;
      }
      if (patch.compaction !== undefined) {
        const thresholds: Record<string, number | undefined> = {
          ...project.compaction,
        };
        for (const [key, value] of Object.entries(patch.compaction)) {
          if (value === null) delete thresholds[key];
          else if (value !== undefined) thresholds[key] = value;
        }
        if (Object.keys(thresholds).length === 0) delete project.compaction;
        else project.compaction = thresholds;
      }
      return {
        state: {
          ...state,
          projects: replaced(state.projects, id, project),
        },
        result: project,
      };
    });
  }

  /** The project a program runs for: its conversation's, or the one whose folder it is in, the innermost first. */
  whose({ folder, conversation }: Whose): string | undefined {
    const { state } = this.store;
    if (conversation !== undefined) return this.store.projectIdOf(conversation);
    if (folder === undefined) return undefined;
    const worker = state.conversations.find(
      ({ checkout }) => checkout?.path === folder,
    );
    if (worker !== undefined)
      return this.store.projectIdOf(worker.workerOf ?? worker.id);
    const holds = (project: Project) =>
      Math.max(
        0,
        ...project.folders
          .filter((path) => within(folder, path))
          .map((path) => path.length),
      );
    return state.projects
      .filter((project) => holds(project) > 0)
      .sort((a, b) => holds(b) - holds(a))[0]?.id;
  }

  /** Deletes a project with its sections and conversations. Its folder is left alone. */
  deleteProject(id: string): Promise<void> {
    return this.store.update(async (state) => {
      this.store.project(state, id);
      const sections = new Set(
        state.sections
          .filter((item) => item.projectId === id)
          .map((item) => item.id),
      );
      const removed = state.conversations.filter(
        (item) => item.sectionId !== undefined && sections.has(item.sectionId),
      );
      await this.host.conversations.retire(removed.map((item) => item.id));
      await this.host.sandboxes.forget(id);
      this.store.afterPublish.push(() =>
        this.onDeleted({
          id,
          sections,
          conversations: new Set(removed.map((item) => item.id)),
        }),
      );
      this.env.log.info(`deleted project ${id}`);
      return {
        ...state,
        projects: state.projects.filter((item) => item.id !== id),
        sections: state.sections.filter((item) => !sections.has(item.id)),
        conversations: state.conversations.filter(
          (item) => !removed.includes(item),
        ),
      };
    });
  }

  createSection(projectId: string, input: CreateSection): Promise<Section> {
    return this.store.change(async (state) => {
      this.store.project(state, projectId);
      const section: Section = {
        id: newId(),
        projectId,
        name: input.name,
        createdAt: Date.now(),
      };
      return {
        state: { ...state, sections: [...state.sections, section] },
        result: section,
      };
    });
  }

  updateSection(id: string, patch: UpdateSection): Promise<Section> {
    return this.store.change(async (state) => {
      const section = { ...this.store.section(state, id) };
      if (patch.name !== undefined) section.name = patch.name;
      setInstructions(section, patch.instructions);
      return {
        state: {
          ...state,
          sections: replaced(state.sections, id, section),
        },
        result: section,
      };
    });
  }

  /** Deletes a section and its conversations. A project keeps at least one section. */
  deleteSection(id: string): Promise<void> {
    return this.store.update(async (state) => {
      const section = this.store.section(state, id);
      const siblings = state.sections.filter(
        (item) => item.projectId === section.projectId,
      );
      if (siblings.length <= 1) {
        throw new WorkspaceError(
          409,
          "A project needs at least one section. Delete the project instead.",
        );
      }
      const removed = state.conversations.filter(
        (item) => item.sectionId === id,
      );
      await this.host.conversations.retire(removed.map((item) => item.id));
      return {
        ...state,
        sections: state.sections.filter((item) => item.id !== id),
        conversations: state.conversations.filter(
          (item) => !removed.includes(item),
        ),
      };
    });
  }
}
