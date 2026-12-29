// Who the coordinators are and how they work: Athena's persona and operating files and each Lead's lead.md, kept in line
// with Core's copy (../coordinator-files.ts reads and writes the files).
import { realpath, rm } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import type {
  CoordinatorProfile,
  UpdateCoordinator,
} from "@workstation/protocol";
import { parseProfile, setOperating } from "../../agent/profiles/profiles.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { HostPart } from "../host/part.ts";
import { oldTexts, withoutOldTexts } from "../instructions/old-texts.ts";
import { setInstructions } from "../workspace/edits.ts";
import type { WorkspaceState } from "../workspace/workspace.ts";
import {
  applyEdit as applyFileEdit,
  coordinatorFile,
  coordinatorFolder,
  editablePath,
  editText,
  ensureCoordinatorFolder,
  type FileEdit,
  leadFile,
  operatingClashed,
  parsePersona,
  readText,
  renderPersona,
  resetOperating,
  settleOperating,
  writeText,
} from "./coordinator-files.ts";

/** The workspace with the coordinator's new profile; her conversation's title follows her name. */
function withProfile(
  state: WorkspaceState,
  profile: CoordinatorProfile,
): WorkspaceState {
  return {
    ...state,
    profile,
    conversations: state.conversations.map((item) =>
      item.id === state.coordinator && item.title !== profile.name
        ? { ...item, title: profile.name }
        : item,
    ),
  };
}

export class CoordinatorProfiles extends HostPart {
  /**
   * Changes the coordinator's name, look or instructions; it uses them from its next answer. Her name and instructions
   * are persona.md and how she works is operating.md, in her folder: this writes them.
   */
  async updateCoordinator(
    patch: UpdateCoordinator,
  ): Promise<CoordinatorProfile> {
    if (
      patch.operating !== undefined &&
      parseProfile(patch.operating) === undefined
    )
      throw new WorkspaceError(
        400,
        "operating.md needs its frontmatter, with a name, before the instructions.",
      );
    const profile = await this.store.change(async (state) => {
      const profile: CoordinatorProfile = { ...state.profile };
      if (patch.name !== undefined) profile.name = patch.name;
      if (patch.avatar !== undefined) profile.avatar = patch.avatar;
      if (patch.color !== undefined) profile.color = patch.color;
      setInstructions(profile, patch.instructions);
      if (patch.sections !== undefined) {
        if (patch.sections.length === 0) delete profile.sections;
        else profile.sections = patch.sections;
      }
      return {
        state: withProfile(state, profile),
        result: profile,
      };
    });
    if (this.env.workstationFolder === undefined) return profile;
    const root = this.store.root();
    try {
      await ensureCoordinatorFolder(root, { profile });
      if (
        patch.name !== undefined ||
        patch.instructions !== undefined ||
        patch.sections !== undefined
      )
        await writeText(
          coordinatorFile(root, "persona"),
          renderPersona(profile),
        );
      if (patch.resetOperating === true) await resetOperating(root);
      else if (patch.operating !== undefined)
        await writeText(
          coordinatorFile(root, "operating"),
          patch.operating.endsWith("\n")
            ? patch.operating
            : `${patch.operating}\n`,
        );
    } catch (error) {
      this.env.log.warn("could not write the coordinator's files", { error });
    }
    await this.syncCoordinator();
    return this.store.state.profile;
  }

  /**
   * Changes one of the coordinator's own files: `persona`, `operating` or `topics/<name>.md`, whole or one passage.
   * Returns the file's path. Her prompt has the change from her next answer.
   */
  async editCoordinatorFile(file: string, edit: FileEdit): Promise<string> {
    if (this.env.workstationFolder === undefined)
      throw new WorkspaceError(409, "There is no Workstation folder here.");
    const root = this.store.root();
    const path = editablePath(root, file);
    if (path === undefined)
      throw new WorkspaceError(
        400,
        'Name "persona", "operating" or "topics/<name>.md"; notes change with admin_self (remember and forget).',
      );
    await ensureCoordinatorFolder(root, { profile: this.store.state.profile });
    await editText(path, (text) => {
      let next: string;
      try {
        next = applyFileEdit(text, edit);
      } catch (error) {
        throw new WorkspaceError(400, (error as Error).message);
      }
      if (
        path === coordinatorFile(root, "operating") &&
        parseProfile(next) === undefined
      )
        throw new WorkspaceError(
          400,
          "operating.md needs its frontmatter, with a name, before the instructions.",
        );
      return next;
    });
    if (path === coordinatorFile(root, "operating") && "write" in edit)
      await settleOperating(root);
    await this.syncCoordinator();
    return path;
  }

  /** The folders Core keeps for the agents in the Workstation folder: the coordinator's, and each project's. */
  ownFolders(): string[] {
    if (this.env.workstationFolder === undefined) return [];
    const root = this.store.root();
    return [
      coordinatorFolder(root),
      ...this.store.state.projects.map((item) =>
        dirname(leadFile(root, item.name)),
      ),
    ];
  }

  /**
   * The real path of a Markdown file in one of those folders, from its full path or, for the coordinator's own, its
   * name. Throws for any other file.
   */
  async ownFile(file: string): Promise<string> {
    if (this.env.workstationFolder === undefined)
      throw new WorkspaceError(409, "There is no Workstation folder here.");
    const name = file.trim();
    const root = this.store.root();
    const asked = isAbsolute(name)
      ? name
      : /^(\.?\/)?notes(\.md)?$/.test(name)
        ? coordinatorFile(root, "notes")
        : editablePath(root, name);
    const missing = () => undefined;
    const path =
      asked === undefined ? undefined : await realpath(asked).catch(missing);
    const folders = await Promise.all(
      this.ownFolders().map((folder) => realpath(folder).catch(missing)),
    );
    // Its real place, so that a link in there leads nowhere else.
    if (
      path === undefined ||
      !path.endsWith(".md") ||
      !folders.some((folder) => folder && path.startsWith(`${folder}/`))
    )
      throw new WorkspaceError(
        400,
        'No such file. Name "notes", "persona", "operating" or "topics/<name>.md", or give the full path of a project\'s notes.md or lead.md in the owner\'s folder.',
      );
    return path;
  }

  /**
   * Puts what was once written for every agent on pages that are gone into the coordinator's persona, where the owner
   * finds it and can change it by asking. It stays where it was until it is in the file.
   */
  async takeOldTexts(): Promise<void> {
    const old = oldTexts(this.store.state);
    if (old.length === 0) return;
    const have = this.store.state.profile.sections ?? [];
    const missing = old.filter(
      ({ title, text }) =>
        !have.some((item) => item.title === title && item.text === text),
    );
    if (missing.length > 0)
      await this.updateCoordinator({ sections: [...have, ...missing] });
    if (this.env.workstationFolder !== undefined) {
      const persona = await readText(
        coordinatorFile(this.store.root(), "persona"),
      ).catch(() => undefined);
      if (!old.every(({ text }) => persona?.includes(text))) return;
    }
    await this.store.update(async (state) => withoutOldTexts(state));
  }

  /** Changes a project Lead's lead.md, whole or one passage; empty removes it. Returns the file's path. */
  async editLead(projectId: string, edit: FileEdit): Promise<string> {
    if (this.env.workstationFolder === undefined)
      throw new WorkspaceError(409, "There is no Workstation folder here.");
    const project = this.store.project(this.store.state, projectId);
    const path = leadFile(this.store.root(), project.name);
    let next: string;
    try {
      next = applyFileEdit((await readText(path)) ?? "", edit);
    } catch (error) {
      throw new WorkspaceError(400, (error as Error).message);
    }
    await this.host.projects.updateProject(projectId, { lead: next });
    return path;
  }

  /**
   * Brings Core's copy of the coordinator in line with her folder, which anyone may have edited: makes the folder the
   * first time (from what Core kept before) and reads persona.md and operating.md.
   */
  async syncCoordinator(): Promise<void> {
    if (this.env.workstationFolder === undefined) return;
    const root = this.store.root();
    try {
      await ensureCoordinatorFolder(root, {
        profile: this.store.state.profile,
      });
      const persona = await readText(coordinatorFile(root, "persona"));
      const operating = await readText(coordinatorFile(root, "operating"));
      setOperating(operating);
      const clashed = await operatingClashed(root);
      await this.store.update(async (state) => {
        const parsed =
          persona === undefined
            ? undefined
            : parsePersona(persona, state.profile.sections ?? []);
        const next: CoordinatorProfile = {
          ...state.profile,
          folder: coordinatorFolder(root),
        };
        if (parsed !== undefined) {
          if (parsed.name !== undefined) next.name = parsed.name;
          if (parsed.instructions === "") delete next.instructions;
          else next.instructions = parsed.instructions;
          if (parsed.sections.length === 0) delete next.sections;
          else next.sections = parsed.sections;
        }
        if (operating === undefined) delete next.operating;
        else next.operating = operating;
        if (clashed) next.operatingClashed = true;
        else delete next.operatingClashed;
        if (JSON.stringify(next) === JSON.stringify(state.profile))
          return state;
        return withProfile(state, next);
      });
    } catch (error) {
      this.env.log.warn("could not read the coordinator's folder", { error });
    }
  }

  /** Takes a project Lead's lead.md, which the owner may have edited, into Core's copy. */
  async readLead(projectId: string): Promise<void> {
    if (this.env.workstationFolder === undefined) return;
    const project = this.store.state.projects.find(
      (item) => item.id === projectId,
    );
    if (project === undefined) return;
    let text: string | undefined;
    try {
      text = (
        await readText(leadFile(this.store.root(), project.name))
      )?.trim();
    } catch (error) {
      this.env.log.warn("could not read lead.md", { error });
      return;
    }
    const lead = text === undefined || text === "" ? undefined : text;
    if (lead === project.lead) return;
    await this.store.update(async (state) => ({
      ...state,
      projects: state.projects.map((item) => {
        if (item.id !== projectId) return item;
        const next = { ...item };
        if (lead === undefined) delete next.lead;
        else next.lead = lead;
        return next;
      }),
    }));
  }

  /** Writes a Lead's lead.md; empty text removes the file. */
  async writeLead(projectName: string, text: string): Promise<void> {
    if (this.env.workstationFolder === undefined) return;
    const path = leadFile(this.store.root(), projectName);
    if (text === "") await rm(path, { force: true });
    else await writeText(path, `${text}\n`);
  }
}
