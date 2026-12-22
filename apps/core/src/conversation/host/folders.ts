// Folders and files: which folder a conversation works in, the files of its project, and the folders the owner gave the
// coordinator.
import { mkdir, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type {
  ProjectPaths,
  SetWorkspaceFolders,
  SkillFileContent,
  WorkspaceFolders,
} from "@workstation/protocol";
import { projectFilePath, readProjectFile } from "../../files/project-files.ts";
import { listProjectPaths } from "../../files/project-paths.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { projectScratch } from "../folders.ts";
import {
  folderFor,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace.ts";
import { HostPart } from "./part.ts";

export class Folders extends HostPart {
  /** The folder a conversation works in; Athena without folders of her own works in the Workstation folder. */
  folderOf(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): string | undefined {
    return (
      folderFor(state, conversation) ??
      (conversation.id === state.coordinator &&
      this.env.workstationFolder !== undefined
        ? this.store.root()
        : undefined)
    );
  }

  /** Where a conversation keeps what it makes: its own folder's outputs/ and scratch/, or its project's scratch folder. */
  folderNote(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): string | undefined {
    if (conversation.checkout !== undefined) return undefined;
    const project = projectOf(state, conversation).project;
    if (project === undefined) {
      if (
        conversation.folder === undefined ||
        conversation.id === state.coordinator
      )
        return undefined;
      return `Your folder is ${conversation.folder}. Put what you make for the owner in outputs/ and working files in scratch/.`;
    }
    if (this.env.workstationFolder === undefined) return undefined;
    const scratch = projectScratch(this.store.root(), project.name);
    return `Keep working files (notes, drafts, throwaway scripts) out of the project's folders: put them in ${scratch}, creating it when needed.`;
  }

  /** The files and folders `@` offers: inside a conversation's folder, or a new conversation's project folder. */
  async projectPaths(
    input: { conversation?: number; project?: string },
    query: string,
  ): Promise<ProjectPaths> {
    const state = this.store.state;
    const root =
      input.conversation !== undefined
        ? folderFor(state, this.store.find(input.conversation, state))
        : input.project !== undefined
          ? this.store.project(state, input.project).folders[0]
          : undefined;
    if (root === undefined) return { root: undefined, entries: [] };
    return {
      root: basename(root),
      entries: await listProjectPaths(root, query.slice(0, 500)),
    };
  }

  /** The folders a conversation's (or a project's) files may be read from: its project's, and its studio's data. */
  #fileFolders(input: { conversation?: number; project?: string }): string[] {
    const state = this.store.state;
    const project =
      input.conversation !== undefined
        ? projectOf(state, this.store.find(input.conversation, state)).project
        : input.project !== undefined
          ? this.store.project(state, input.project)
          : undefined;
    if (project === undefined) return [];
    return project.studio === undefined
      ? [...project.folders]
      : [
          ...project.folders,
          join(this.store.root(), "studios", project.studio),
        ];
  }

  /** One file of a conversation's project, read-only, for the viewer; anything outside its folders is refused. */
  async projectFile(
    input: { conversation?: number; project?: string },
    path: string,
  ): Promise<SkillFileContent> {
    const content = await readProjectFile(this.#fileFolders(input), path);
    if (content === undefined)
      throw new WorkspaceError(404, "The project has no such file.");
    return content;
  }

  /** The real path of one file of a conversation's project, to send as it is. */
  async projectFileRealPath(
    input: { conversation?: number; project?: string },
    path: string,
  ): Promise<string> {
    const real = await projectFilePath(this.#fileFolders(input), path);
    if (real === undefined)
      throw new WorkspaceError(404, "The project has no such file.");
    return real;
  }

  /** The folders the global coordinator works in. */
  async workspaceFolders(): Promise<WorkspaceFolders> {
    const folders = await Promise.all(
      (this.store.state.workspaceFolders ?? []).map(async (path) => ({
        path,
        exists:
          (await stat(path).catch(() => undefined))?.isDirectory() === true,
      })),
    );
    return { folders };
  }

  /** Adds a folder (it must exist) to the global coordinator's workspace folders, or forgets one. */
  async setWorkspaceFolders(
    change: SetWorkspaceFolders,
  ): Promise<WorkspaceFolders> {
    let added: string | undefined;
    if (change.add !== undefined) {
      if (!isAbsolute(change.add) && !change.add.startsWith("~"))
        throw new WorkspaceError(400, "Give the folder's full path.");
      added = resolve(
        change.add.replace(/^~(?=$|\/)/, this.env.skills.userHome),
      );
      const info = await stat(added).catch(() => undefined);
      if (info?.isDirectory() !== true)
        throw new WorkspaceError(400, `${added} is not a folder.`);
      if ((this.store.state.workspaceFolders ?? []).includes(added))
        throw new WorkspaceError(409, `${added} is already in the list.`);
    }
    await this.store.update(async (current) => {
      const list = (current.workspaceFolders ?? []).filter(
        (path) => path !== change.remove,
      );
      if (added !== undefined) list.push(added);
      return {
        ...current,
        workspaceFolders: list.length === 0 ? undefined : list,
      };
    });
    return this.workspaceFolders();
  }

  /** Makes a folder for a new project, only inside one of the workspace folders; returns its full path. */
  async makeWorkspaceFolder(path: string): Promise<string> {
    const target = resolve(path);
    const inside = (this.store.state.workspaceFolders ?? []).some((root) => {
      const rel = relative(root, target);
      return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
    });
    if (!inside)
      throw new WorkspaceError(
        403,
        "That is outside the workspace folders the owner gave the coordinator.",
      );
    await mkdir(target, { recursive: true });
    return target;
  }
}
