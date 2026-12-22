// The skill folders Core looks in and the files of the skills it found: the catalog the Skills page shows, adding,
// hiding and forgetting folders, and reading a found skill's files. Split out of the host, which keeps the
// conversations; this part only needs the workspace's state and a way to change it.
import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import type {
  SetSkillRoots,
  SkillCatalog,
  SkillFile,
  SkillFileContent,
} from "@workstation/protocol";
import { WorkspaceError } from "../shared/workspace-error.ts";
import { fileInSkill, type SkillScan } from "../skills/scan.ts";
import { SkillService } from "../skills/service.ts";
import { resolveSkills } from "../skills/skills.ts";
import type { WorkspaceState } from "./workspace.ts";

/** What the admin needs of the host: the current workspace, and one change at a time to it. */
export type WorkspaceAccess = {
  readonly state: WorkspaceState;
  change(
    change: (
      state: WorkspaceState,
    ) => Promise<{ state: WorkspaceState; result: undefined }>,
  ): Promise<undefined>;
};

/** The owner's choices about skill folders, as the scanner takes them. */
export const rootChoices = (state: WorkspaceState) => ({
  added: state.skillRoots ?? [],
  hidden: state.hiddenSkillRoots,
  custom: state.customSkillRoots,
  removed: state.removedSkillRoots,
});

export class SkillsAdmin {
  readonly #skills: SkillService;
  readonly #access: WorkspaceAccess;

  constructor(skills: SkillService, access: WorkspaceAccess) {
    this.#skills = skills;
    this.#access = access;
  }

  /** Every scan Core knows of: the machine's and each project folder's. Only skills these found are shown or opened. */
  allScans(): Promise<SkillScan[]> {
    const state = this.#access.state;
    const folders = [
      undefined,
      ...new Set(state.projects.flatMap((project) => project.folders)),
    ];
    return Promise.all(
      folders.map((folder) => this.#skills.scan(folder, rootChoices(state))),
    );
  }

  /** Every skill found, with the switches for new conversations; with a project, its folder's and switches too. */
  async catalog(projectId?: string): Promise<SkillCatalog> {
    const state = this.#access.state;
    const project =
      projectId === undefined
        ? undefined
        : state.projects.find((item) => item.id === projectId);
    if (projectId !== undefined && project === undefined)
      throw new WorkspaceError(404, "No such project.");
    const scan = await this.#skills.scan(
      project?.folders[0],
      rootChoices(state),
    );
    return {
      skills: resolveSkills(scan.skills, {
        defaults: state.skills,
        project: project?.skills,
      }).map(({ dir: _dir, ...skill }) => skill),
      roots: scan.roots,
      defaults: state.skills ?? {},
      removedRoots: (state.removedSkillRoots ?? []).length,
    };
  }

  /**
   * Switches skill folders on or off, adds a folder by path, or forgets an added one. Only folders Core lists for the
   * machine or a project are accepted; an added folder must exist.
   */
  async setRoots(change: SetSkillRoots): Promise<void> {
    const state = this.#access.state;
    const listed = (await this.allScans()).flatMap((scan) => scan.roots);
    const known = (path: string) => listed.find((root) => root.path === path);
    for (const path of Object.keys(change.roots ?? {}))
      if (known(path) === undefined)
        throw new WorkspaceError(
          404,
          `${path} is not a skill folder Core lists.`,
        );
    let added: string | undefined;
    if (change.add !== undefined) {
      added = resolve(change.add.replace(/^~(?=$|\/)/, this.#skills.userHome));
      if (!isAbsolute(change.add) && !change.add.startsWith("~"))
        throw new WorkspaceError(400, "Give the folder's full path.");
      const info = await stat(added).catch(() => undefined);
      if (info?.isDirectory() !== true)
        throw new WorkspaceError(400, `${added} is not a folder.`);
      if (known(added) !== undefined)
        throw new WorkspaceError(409, `${added} is already a skill folder.`);
    }
    if (
      change.remove !== undefined &&
      !(state.customSkillRoots ?? []).includes(change.remove) &&
      known(change.remove) === undefined
    )
      throw new WorkspaceError(404, `${change.remove} is not in the list.`);
    await this.#access.change(async (current) => {
      const vendors = new Set(current.skillRoots ?? []);
      const hidden = new Set(current.hiddenSkillRoots ?? []);
      const custom = new Set(current.customSkillRoots ?? []);
      const removed = new Set(current.removedSkillRoots ?? []);
      if (change.restore === true) removed.clear();
      for (const [path, on] of Object.entries(change.roots ?? {})) {
        if (known(path)?.scope === "other") {
          if (on) vendors.add(path);
          else vendors.delete(path);
        } else if (on) hidden.delete(path);
        else hidden.add(path);
      }
      if (added !== undefined) {
        custom.add(added);
        removed.delete(added);
      }
      if (change.remove !== undefined) {
        if (custom.has(change.remove)) custom.delete(change.remove);
        else removed.add(change.remove);
        hidden.delete(change.remove);
        vendors.delete(change.remove);
      }
      const list = (set: Set<string>) =>
        set.size === 0 ? undefined : [...set].sort();
      return {
        state: {
          ...current,
          skillRoots: list(vendors),
          hiddenSkillRoots: list(hidden),
          customSkillRoots: custom.size === 0 ? undefined : [...custom],
          removedSkillRoots: list(removed),
        },
        result: undefined,
      };
    });
  }

  /** A found skill's `SKILL.md` and files, read-only; a path no scan found is refused. */
  async file(path: string): Promise<SkillFile> {
    const file = await this.#skills.file(path, await this.allScans());
    if (file === undefined)
      throw new WorkspaceError(404, "No skill Core found has that file.");
    return file;
  }

  /** One file of a found skill, read-only; a file outside the skill's folder is refused. */
  async fileContent(path: string, file: string): Promise<SkillFileContent> {
    const content = await this.#skills.view(path, file, await this.allScans());
    if (content === undefined)
      throw new WorkspaceError(404, "That skill has no such file.");
    return content;
  }

  /** The folder of a found skill, or one file in it, to show in the file manager; anything else is refused. */
  async pathToOpen(path: string, file?: string): Promise<string> {
    const skill = SkillService.found(path, await this.allScans());
    if (skill === undefined)
      throw new WorkspaceError(404, "No skill Core found has that file.");
    if (file === undefined) return skill.dir;
    const real = await fileInSkill(skill.dir, file);
    if (real === undefined)
      throw new WorkspaceError(404, "That skill has no such file.");
    return real;
  }
}
