// Folders and files: which folder a conversation works in, the files of its project, and the folders the owner gave the
// coordinator.
import { mkdir, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import type {
  FileAttachment,
  ProjectPaths,
  SetWorkspaceFolders,
  SkillFileContent,
  WorkspaceFolders,
} from "@workstation/protocol";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { dataFolderAt } from "../../base/storage/home.ts";
import {
  projectFilePath,
  readProjectFile,
} from "../../computer/files/project-files.ts";
import { listProjectPaths } from "../../computer/files/project-paths.ts";
import { HostPart } from "../host/part.ts";
import {
  folderFor,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "./workspace.ts";
import { keepFile, projectScratch } from "./workstation-folder.ts";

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
    const { project } = projectOf(state, conversation);
    const heavy = this.env.computers.on.find(
      (item) => item.id === project?.computer,
    );
    const own = this.#ownNote(state, conversation);
    return heavy === undefined
      ? own
      : [
          own,
          `Run heavy commands of this project, such as long builds and big test runs, on ${heavy.name} with the tool run_there.`,
        ]
          .filter(Boolean)
          .join("\n\n");
  }

  #ownNote(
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

  /** Where a conversation's own files are: its folder, its project's scratch folder, or a place for Athena's. */
  #ownFolder(conversation: StoredConversation): string {
    const { project } = projectOf(this.store.state, conversation);
    return project !== undefined
      ? projectScratch(this.store.root(), project.name)
      : (conversation.folder ??
          join(this.store.root(), "attachments", String(conversation.id)));
  }

  /**
   * Keeps copies of the files sent with a message, in `attachments/` of the conversation's own folder, and returns
   * where. A file already there with the same content, as when a send is retried, is used again.
   */
  async keepFiles(
    id: number,
    files: readonly FileAttachment[],
  ): Promise<string[]> {
    if (files.length === 0) return [];
    if (this.env.workstationFolder === undefined)
      throw new WorkspaceError(409, "There is no Workstation folder here.");
    const folder = join(
      this.#ownFolder(this.store.stored(this.store.state, id)),
      "attachments",
    );
    await mkdir(folder, { recursive: true });
    const kept: string[] = [];
    for (const { name, data } of files)
      kept.push(await keepFile(folder, name, Buffer.from(data, "base64")));
    return kept;
  }

  /**
   * The folders a conversation's (or a project's) files may be read from: its project's, its studio's data, and where
   * its own files are.
   */
  #fileFolders(input: { conversation?: number; project?: string }): string[] {
    const state = this.store.state;
    const conversation = this.store.find(input.conversation ?? 0, state);
    const project =
      conversation !== undefined
        ? projectOf(state, conversation).project
        : input.project !== undefined
          ? this.store.project(state, input.project)
          : undefined;
    return [
      ...(project?.folders ?? []),
      ...(project?.studio === undefined
        ? []
        : [join(dataFolderAt(this.store.root()).studioData, project.studio)]),
      ...(conversation === undefined || this.env.workstationFolder === undefined
        ? []
        : [this.#ownFolder(conversation)]),
    ];
  }

  /** One file of a conversation's project, read-only, for the viewer; anything outside its folders is refused. */
  async projectFile(
    input: { conversation?: number; project?: string },
    path: string,
  ): Promise<SkillFileContent> {
    const content = await readProjectFile(this.#fileFolders(input), path);
    if (content === undefined)
      throw new WorkspaceError(404, "There is no such file here.");
    return content;
  }

  /** The real path of one file of a conversation's project, to send as it is. */
  async projectFileRealPath(
    input: { conversation?: number; project?: string },
    path: string,
  ): Promise<string> {
    const real = await projectFilePath(this.#fileFolders(input), path);
    if (real === undefined)
      throw new WorkspaceError(404, "There is no such file here.");
    return real;
  }

  /** Where a conversation's agent keeps working files. */
  scratchOf(id: number): string {
    const conversation = this.store.stored(this.store.state, id);
    const { project } = projectOf(this.store.state, conversation);
    return project !== undefined
      ? projectScratch(this.store.root(), project.name)
      : join(conversation.folder ?? this.store.root(), "scratch");
  }

  /** The real path of a file an agent made to be looked at: where it works, or in the Workstation folder. */
  async madeFile(id: number, path: string): Promise<string | undefined> {
    const { state } = this.store;
    const works = this.folderOf(state, this.store.stored(state, id));
    return projectFilePath(
      [
        ...(works === undefined ? [] : [works]),
        ...this.#fileFolders({ conversation: id }),
        this.store.root(),
      ],
      path.replace(/^~(?=\/)/, this.env.skills.userHome),
    );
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

  /** The full path of a folder a coordinator may make, which is one inside a workspace folder. */
  newFolder(path: string): string {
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
    return target;
  }

  /** Makes a folder for a new project; returns its full path. */
  async makeWorkspaceFolder(path: string): Promise<string> {
    const target = this.newFolder(path);
    await mkdir(target, { recursive: true });
    return target;
  }
}
