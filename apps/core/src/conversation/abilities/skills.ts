// Skills: found on the machine, switched on or off like tools, and used with /skill:name or $name.
import { join, sep } from "node:path";
import type {
  Project,
  SetSkillRoots,
  SetSkills,
  SkillCatalog,
  SkillFile,
  SkillFileContent,
} from "@workstation/protocol";
import { agentDefs, agentFolder } from "../../agent/agents/use.ts";
import {
  type CallAs,
  type ConversationSkills,
  expandSkillCommand,
  expandSkillMentions,
  resolveSkills,
  skillText,
} from "../../agent/skills/skills.ts";
import type { FoundSkill } from "../../base/shared/found-skill.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { ownSkillName } from "../../models/claude-code/own-things/own-skills.ts";
import { OTHER_STEP } from "../../models/claude-code/session/names.ts";
import { HostPart } from "../host/part.ts";
import { folderFor, type StoredConversation } from "../workspace/workspace.ts";
import { rootChoices, SkillsAdmin } from "./skill-folders.ts";

export class Skills extends HostPart {
  get #admin(): SkillsAdmin {
    return new SkillsAdmin(this.env.skills, this.store);
  }

  /**
   * The whole text of the skills an agent's file starts it with, of those that are on here. A helper names its own
   * folder too: it is shown no list of skills, so it starts with all that are in there.
   */
  async textsOf(
    id: number,
    names: readonly string[] = [],
    own?: string,
  ): Promise<string[]> {
    if (names.length === 0 && own === undefined) return [];
    const found = await this.conversationSkills(id, own);
    const on = (found?.skills ?? []).filter(
      (skill) => skill.enabled && skill.status === "ok",
    );
    const wanted = new Set([
      ...names.flatMap((name) => on.find((skill) => skill.name === name) ?? []),
      ...(own === undefined
        ? []
        : on.filter(({ path }) => path.startsWith(join(own, "skills") + sep))),
    ]);
    return Promise.all([...wanted].map((skill) => skillText(skill)));
  }

  /** The folder of the agent a conversation has become; none for a project's agent that has the name of the owner's. */
  async #folderOfAgent({ id, agent }: StoredConversation) {
    if (agent === undefined) return undefined;
    const def = (await agentDefs.lookup(id)).find(({ name }) => name === agent);
    return def && agentFolder(def);
  }

  /** A conversation's skills, its folder's instruction files and its model's window: for its prompt. */
  async conversationSkills(
    id: number,
    /** The folder of the agent they are for, where that is not the one the conversation has become. */
    own?: string,
  ): Promise<ConversationSkills | undefined> {
    const state = this.store.state;
    const stored = this.store.find(id, state);
    if (stored === undefined) return undefined;
    const folder = folderFor(state, stored);
    const [scan, folderFiles] = await Promise.all([
      this.env.skills.scan(folder, {
        ...rootChoices(state),
        agent: own ?? (await this.#folderOfAgent(stored)),
      }),
      this.env.skills.folderFiles(folder),
    ]);
    const model = this.host.models.answering(state, stored);
    const skills = resolveSkills(
      scan.skills,
      this.host.switches.levels("skills", state, stored),
      this.host.switches.levels("tools", state, stored),
    );
    const calls = this.#calls(stored);
    return {
      skills,
      itself: new Set(
        skills.filter((skill) => calls(skill)).map(({ name }) => name),
      ),
      folderFiles,
      window: this.host.models.modelOf(model)?.contextWindow,
    };
  }

  /**
   * What Claude Code calls each skill it runs itself here. It has no name for one whose text starts programs
   * (own-skills.ts), one
   * that only the owner may call, one that is to run in an agent, or one that is off: the text of those goes along, as
   * on pi.
   */
  #calls(stored: StoredConversation): CallAs {
    const itself =
      this.host.models.onClaude(this.store.state, stored) &&
      this.host.tools
        .toolsFor(this.store.state, stored)
        .some(({ name }) => name === OTHER_STEP);
    return (skill) =>
      !itself ||
      !("enabled" in skill && skill.enabled === true) ||
      !skill.modelInvocable ||
      skill.status !== "ok"
        ? undefined
        : skill.plugin !== undefined
          ? skill.name
          : skill.startsPrograms || skill.fork === true
            ? undefined
            : ownSkillName(skill.name);
  }

  /** Those Claude Code is given for a conversation; it has the plugins' already. */
  async runItself(id: number): Promise<FoundSkill[]> {
    const found = await this.conversationSkills(id);
    return (found?.skills ?? []).filter(
      ({ name, plugin }) => plugin === undefined && found?.itself.has(name),
    );
  }

  /** `/skill:name [text]`, or `$name` anywhere in the text: what the model gets instead of it, or undefined for any other text. */
  async expandSkill(
    id: number,
    text: string,
  ): Promise<{ text: string } | undefined> {
    if (!text.trimStart().startsWith("/skill:") && !text.includes("$"))
      return undefined;
    const found = await this.conversationSkills(id);
    const stored = this.store.find(id);
    const calls = stored && this.#calls(stored);
    const expanded =
      (await expandSkillCommand(text, found?.skills ?? [], calls)) ??
      (await expandSkillMentions(text, found?.skills ?? [], calls));
    if (expanded === undefined) return undefined;
    if ("missing" in expanded)
      throw new WorkspaceError(404, `No skill is called ${expanded.missing}.`);
    return expanded;
  }

  // The skill folders' files and choices live in skill-folders.ts.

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
