// Skills: found on the machine, switched on or off like tools, and used with /skill:name or $name.
import type {
  Project,
  SetSkillRoots,
  SetSkills,
  SkillCatalog,
  SkillFile,
  SkillFileContent,
} from "@workstation/protocol";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import {
  type ConversationSkills,
  expandSkillCommand,
  expandSkillMentions,
  resolveSkills,
  skillText,
} from "../../skills/skills.ts";
import { rootChoices, SkillsAdmin } from "../skills-admin.ts";
import { folderFor } from "../workspace.ts";
import { HostPart } from "./part.ts";

export class Skills extends HostPart {
  get #admin(): SkillsAdmin {
    return new SkillsAdmin(this.env.skills, this.store);
  }

  /** The whole text of the skills an agent's file starts it with, of those that are on here. */
  async textsOf(id: number, names: readonly string[] = []): Promise<string[]> {
    if (names.length === 0) return [];
    const found = await this.conversationSkills(id);
    return Promise.all(
      names
        .map((name) =>
          found?.skills.find(
            (skill) =>
              skill.name === name && skill.enabled && skill.status === "ok",
          ),
        )
        .filter((skill) => skill !== undefined)
        .map((skill) => skillText(skill)),
    );
  }

  /** A conversation's skills, its folder's instruction files and its model's window: for its prompt. */
  async conversationSkills(
    id: number,
  ): Promise<ConversationSkills | undefined> {
    const state = this.store.state;
    const stored = this.store.find(id, state);
    if (stored === undefined) return undefined;
    const folder = folderFor(state, stored);
    const [scan, folderFiles] = await Promise.all([
      this.env.skills.scan(folder, rootChoices(state)),
      this.env.skills.folderFiles(folder),
    ]);
    const model = this.host.models.modelFor(state, stored);
    return {
      skills: resolveSkills(
        scan.skills,
        this.host.switches.levels("skills", state, stored),
      ),
      folderFiles,
      window: this.host.models.modelOf(model)?.contextWindow,
    };
  }

  /** `/skill:name [text]`, or `$name` anywhere in the text: what the model gets instead of it, or undefined for any other text. */
  async expandSkill(
    id: number,
    text: string,
  ): Promise<{ text: string } | undefined> {
    if (!text.trimStart().startsWith("/skill:") && !text.includes("$"))
      return undefined;
    const found = await this.conversationSkills(id);
    const expanded =
      (await expandSkillCommand(text, found?.skills ?? [])) ??
      (await expandSkillMentions(text, found?.skills ?? []));
    if (expanded === undefined) return undefined;
    if ("missing" in expanded)
      throw new WorkspaceError(404, `No skill is called ${expanded.missing}.`);
    return expanded;
  }

  // The skill folders' files and choices live in skills-admin.ts.

  skillCatalog(projectId?: string): Promise<SkillCatalog> {
    return this.#admin.catalog(projectId);
  }

  async setSkillRoots(change: SetSkillRoots): Promise<SkillCatalog> {
    await this.#admin.setRoots(change);
    return this.skillCatalog();
  }

  skillFile(path: string): Promise<SkillFile> {
    return this.#admin.file(path);
  }

  skillFileContent(path: string, file: string): Promise<SkillFileContent> {
    return this.#admin.fileContent(path, file);
  }

  skillPathToOpen(path: string): Promise<string> {
    return this.#admin.pathToOpen(path);
  }

  /** Forgets cached scans, so the next read looks at the disk again. */
  refreshSkills(): void {
    this.env.skills.refresh();
  }

  setDefaultSkills(change: SetSkills): Promise<SkillCatalog> {
    this.host.switches.checkNames("a skill", change.skills);
    return this.host.switches
      .setDefaultSwitches("skills", change.skills)
      .then(() => this.skillCatalog());
  }

  setProjectSkills(id: string, change: SetSkills): Promise<Project> {
    this.host.switches.checkNames("a skill", change.skills);
    return this.host.switches.setProjectSwitches(id, "skills", change.skills);
  }

  setConversationSkills(id: number, change: SetSkills): Promise<void> {
    this.host.switches.checkNames("a skill", change.skills);
    return this.host.switches.setConversationSwitches(
      id,
      "skills",
      change.skills,
    );
  }
}
