// Agent definitions as Core serves them: scans for a folder, kept for a moment, and the owner's own files in
// Workstation's `agents` folder, which is the only place the app writes.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  AgentDefCatalog,
  PersonaCatalog,
  SaveAgentDef,
} from "@workstation/protocol";
import { WorkspaceError } from "../conversation/workspace.ts";
import { parseFrontmatter } from "../skills/frontmatter.ts";
import { personaRoots, scanPersonas } from "./personas.ts";
import { agentRoots, scanAgents } from "./scan.ts";

const FRESH_MS = 2_000;

export class AgentService {
  readonly userHome: string;
  readonly workstationHome: string;
  readonly #scans = new Map<
    string,
    { at: number; scan: Promise<AgentDefCatalog> }
  >();

  constructor(options: { userHome?: string; workstationHome: string }) {
    this.userHome = options.userHome ?? homedir();
    this.workstationHome = options.workstationHome;
  }

  scan(folder: string | undefined): Promise<AgentDefCatalog> {
    const key = folder ?? "";
    const cached = this.#scans.get(key);
    const now = Date.now();
    if (cached !== undefined && now - cached.at < FRESH_MS) return cached.scan;
    const scan = agentRoots({
      folder,
      userHome: this.userHome,
      workstationHome: this.workstationHome,
    }).then(scanAgents);
    this.#scans.set(key, { at: now, scan });
    return scan;
  }

  async personas(folder: string | undefined): Promise<PersonaCatalog> {
    return {
      personas: await scanPersonas(
        await personaRoots({
          folder,
          userHome: this.userHome,
          workstationHome: this.workstationHome,
        }),
      ),
    };
  }

  #file(name: string, kind = "agents"): string {
    return join(this.workstationHome, kind, `${name}.md`);
  }

  async save(input: SaveAgentDef, kind = "agents"): Promise<void> {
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
    await mkdir(join(this.workstationHome, kind), { recursive: true });
    await writeFile(this.#file(input.name, kind), input.text);
    this.#scans.clear();
  }

  async remove(name: string, kind = "agents"): Promise<void> {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(name))
      throw new WorkspaceError(400, "That is not an agent name.");
    await rm(this.#file(name, kind), { force: true });
    this.#scans.clear();
  }
}
