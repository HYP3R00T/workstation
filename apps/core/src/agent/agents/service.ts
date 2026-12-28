// Agent definitions as Core serves them: scans for a folder, kept for a moment, and the owner's own files. A new one is
// written to `agents/` in their folder; one kept in `~/.agents/agents` is changed there.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { SaveAgentDef } from "@workstation/protocol";
import { parseFrontmatter } from "../../base/shared/frontmatter.ts";
import type { Plugins } from "../../base/shared/plugins.ts";
import { rootsOf, type StudioRoots } from "../../base/shared/studio-roots.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { replaceProfiles } from "../profiles/profiles.ts";
import {
  type AgentScan,
  type AgentSources,
  agentRoots,
  scanAgents,
} from "./scan.ts";

const FRESH_MS = 2_000;

export class AgentService {
  readonly userHome: string;
  readonly #owner: string;
  readonly #sources: () => AgentSources;
  readonly #folders: () => {
    custom: string[];
    hidden: string[];
    removed: string[];
  };
  readonly #studios: StudioRoots | undefined;
  readonly #plugins: Plugins;
  readonly #scans = new Map<string, { at: number; scan: Promise<AgentScan> }>();

  constructor(options: {
    userHome?: string;
    /** The owner's folder. */
    owner: string;
    sources?: () => AgentSources;
    /** The folders the owner added and the ones switched off. */
    folders?: () => { custom: string[]; hidden: string[]; removed: string[] };
    /** What the studios that are on bring. */
    studios?: StudioRoots | undefined;
    /** The plugins Claude Code has. */
    plugins?: Plugins | undefined;
  }) {
    this.userHome = options.userHome ?? homedir();
    this.#owner = options.owner;
    this.#folders =
      options.folders ?? (() => ({ custom: [], hidden: [], removed: [] }));
    this.#sources = options.sources ?? (() => ({}));
    this.#studios = options.studios;
    this.#plugins = options.plugins ?? (async () => []);
  }

  scan(folder: string | undefined): Promise<AgentScan> {
    const sources = this.#sources();
    const { custom, hidden, removed } = this.#folders();
    const studios = rootsOf(this.#studios, "agents");
    const key = `${folder ?? ""}\n${sources.claude !== false}\n${sources.plugins !== false}\n${custom.join("|")}\n${hidden.join("|")}\n${removed.join("|")}\n${studios.map((root) => root.path).join("|")}`;
    const cached = this.#scans.get(key);
    const now = Date.now();
    if (cached !== undefined && now - cached.at < FRESH_MS) return cached.scan;
    const scan = this.#plugins()
      .then((installed) =>
        agentRoots({
          installed,
          folder,
          userHome: this.userHome,
          owner: this.#owner,
          sources,
          custom,
          studios,
          hidden,
          removed,
        }),
      )
      .then(scanAgents)
      .then((found) => {
        // A file of the owner's own with a built-in profile's name replaces it.
        replaceProfiles(
          found.agents.filter(
            (agent) =>
              agent.scope === "user" && agent.editable && agent.status === "ok",
          ),
        );
        return found;
      });
    this.#scans.set(key, { at: now, scan });
    if (this.#scans.size > 50)
      for (const [name, value] of this.#scans)
        if (now - value.at >= FRESH_MS) this.#scans.delete(name);
    return scan;
  }

  /** The owner's file for an agent of this name: the one there is, else a new one in their folder. */
  async #file(name: string): Promise<string> {
    const { agents } = await this.scan(undefined);
    return (
      agents.find((agent) => agent.editable && agent.name === name)?.path ??
      join(this.#owner, "agents", `${name}.md`)
    );
  }

  async save(input: SaveAgentDef): Promise<void> {
    const parsed = parseFrontmatter(input.text);
    if (parsed === undefined)
      throw new WorkspaceError(
        400,
        "Start the file with a --- frontmatter block.",
      );
    if (parsed.fields.name?.trim() !== input.name)
      throw new WorkspaceError(
        400,
        `The frontmatter name must be "${input.name}".`,
      );
    if ((parsed.fields.description ?? "").trim() === "")
      throw new WorkspaceError(400, "Give it a description.");
    const path = await this.#file(input.name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, input.text);
    this.#scans.clear();
  }

  async remove(name: string): Promise<void> {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(name))
      throw new WorkspaceError(400, "That is not an agent name.");
    await rm(await this.#file(name), { force: true });
    this.#scans.clear();
  }

  /** Forgets every scan, so the next read looks at the disk again. */
  refresh(): void {
    this.#scans.clear();
  }
}
