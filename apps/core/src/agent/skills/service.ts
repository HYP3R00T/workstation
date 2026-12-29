// Skills as Core serves them: scans for a folder, kept for a moment so one request's prompt sections and the sidebar
// share them, and the read-only view of a found skill's file.

import { homedir } from "node:os";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  FolderFile,
  SkillFile,
  SkillFileContent,
} from "@workstation/protocol";
import type { FoundSkill } from "../../base/shared/found-skill.ts";
import { given } from "../../base/shared/given.ts";
import type { Plugins } from "../../base/shared/plugins.ts";
import { rootsOf, type StudioRoots } from "../../base/shared/studio-roots.ts";
import { viewFile } from "../../computer/files/view-file.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { folderFiles } from "./folder-files.ts";
import {
  MAX_SKILL_BYTES,
  pluginSkills,
  type RootChoices,
  type SkillScan,
  scanSkills,
  skillFiles,
  skillRoots,
} from "./scan.ts";

/** How long a scan is reused: long enough for one request, short enough that a new skill shows up at once. */
const FRESH_MS = 2_000;

type SkillServiceOptions = {
  /** The owner's home folder, where `~/.agents` and the rest live. */
  userHome?: string;
  /** Workstation's data folder; its `skills` folder is a root. */
  workstationHome: string;
  /** The folder of skills that ship with Workstation; the repository's `skills` unless given. */
  builtIn?: string | undefined;
  /** What the studios that are on bring. */
  studios?: StudioRoots | undefined;
  /** The plugins Claude Code has. */
  plugins?: Plugins | undefined;
};

/** The skills that ship with Workstation, found from this file in the repository. */
const SHIPPED = fileURLToPath(
  new URL("../../../../../skills", import.meta.url),
);

export class SkillService {
  readonly userHome: string;
  readonly workstationHome: string;
  readonly builtIn: string;
  readonly #studios: StudioRoots | undefined;
  readonly #plugins: Plugins;
  readonly #scans = new Map<string, { at: number; scan: Promise<SkillScan> }>();
  readonly #files = new Map<
    string,
    { at: number; files: Promise<FolderFile[]> }
  >();

  constructor(options: SkillServiceOptions) {
    this.userHome = options.userHome ?? homedir();
    this.workstationHome = options.workstationHome;
    this.builtIn = options.builtIn ?? SHIPPED;
    this.#studios = options.studios;
    this.#plugins = options.plugins ?? (async () => []);
  }

  /** The skills for a folder (or none), with the owner's choices about roots. */
  scan(folder: string | undefined, choices: RootChoices): Promise<SkillScan> {
    const list = (paths: readonly string[] | undefined) =>
      [...(paths ?? [])].sort().join("\t");
    const studios = rootsOf(this.#studios, "skills");
    const key = [
      folder ?? "",
      choices.agent ?? "",
      list(choices.added),
      list(choices.hidden),
      list(choices.custom),
      list(choices.removed),
      list(studios.map((root) => root.path)),
    ].join("\n");
    const now = Date.now();
    const cached = this.#scans.get(key);
    if (cached !== undefined && now - cached.at < FRESH_MS) return cached.scan;
    const scan = skillRoots({
      folder,
      userHome: this.userHome,
      workstationHome: this.workstationHome,
      builtIn: this.builtIn,
      ...choices,
      studios,
    }).then(async (roots) => {
      const [found, theirs] = await Promise.all([
        scanSkills(roots),
        this.#plugins().then(pluginSkills),
      ]);
      return { ...found, skills: [...found.skills, ...theirs] };
    });
    this.#scans.set(key, { at: now, scan });
    if (this.#scans.size > 50) this.#prune(now);
    return scan;
  }

  /** The instruction files for a folder. */
  folderFiles(folder: string | undefined): Promise<FolderFile[]> {
    if (folder === undefined) return Promise.resolve([]);
    const now = Date.now();
    const cached = this.#files.get(folder);
    if (cached !== undefined && now - cached.at < FRESH_MS) return cached.files;
    const files = folderFiles(folder, this.userHome);
    this.#files.set(folder, { at: now, files });
    if (this.#files.size > 50) this.#prune(now);
    return files;
  }

  /** Forgets every scan, for the Skills page's refresh. */
  refresh(): void {
    this.#scans.clear();
    this.#files.clear();
  }

  #prune(now: number): void {
    for (const [key, value] of this.#scans)
      if (now - value.at >= FRESH_MS) this.#scans.delete(key);
    for (const [key, value] of this.#files)
      if (now - value.at >= FRESH_MS) this.#files.delete(key);
  }

  /** The found skill whose `SKILL.md` is at `path`; only a path some scan in `scans` found counts. */
  static found(
    path: string,
    scans: readonly SkillScan[],
  ): FoundSkill | undefined {
    return scans
      .flatMap((scan) => scan.skills)
      .find((item) => item.path === path || item.alsoAt?.includes(path));
  }

  /** A found skill's `SKILL.md` and files; only a path some scan in `scans` found is read. */
  async file(
    path: string,
    scans: readonly SkillScan[],
  ): Promise<SkillFile | undefined> {
    const skill = SkillService.found(path, scans);
    if (skill === undefined || skill.bytes > MAX_SKILL_BYTES) return undefined;
    const text = await readOpen(skill.path).catch(() => undefined);
    if (text === undefined) return undefined;
    return {
      name: skill.name,
      description: skill.description,
      ...given({ card: skill.card }),
      path: skill.path,
      dir: skill.dir,
      text,
      // A command is one file among others.
      files:
        basename(skill.path) === "SKILL.md" ? await skillFiles(skill.dir) : [],
    };
  }

  /** One file of a found skill, read-only. */
  async view(
    path: string,
    file: string,
    scans: readonly SkillScan[],
  ): Promise<SkillFileContent | undefined> {
    const skill = SkillService.found(path, scans);
    return skill === undefined ? undefined : viewFile(skill.dir, file);
  }
}
