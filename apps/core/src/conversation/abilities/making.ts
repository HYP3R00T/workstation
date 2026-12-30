// What agents and the owner make as files: skills, agents and tools, each at the level it is for. Everywhere is the
// owner's folder; a project's are in its `.agents`, a studio's in its own folder. docs/develop/agents.md, "Places".
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type {
  ConnectService,
  MadeTool,
  ServiceInfo,
} from "@workstation/protocol";
import {
  type MadeToolFile,
  parseTool,
  TOOL_NAME,
} from "../../agent/tools/made/file.ts";
import { parseServer } from "../../agent/tools/server/file.ts";
import { SERVICES, serviceFile } from "../../agent/tools/server/services.ts";
import { parseFrontmatter } from "../../base/shared/frontmatter.ts";
import { given } from "../../base/shared/given.ts";
import {
  ownerPlaces,
  type Place,
  type PlaceKind,
  projectPlaces,
} from "../../base/shared/places.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { HostPart } from "../host/part.ts";
import { projectOf } from "../workspace/workspace.ts";

type MakeKind = "skill" | "agent" | "tool" | "server";
type MakeLevel = "everywhere" | "project" | "studio" | "agent";

/** One of these files, as it is for one conversation. */
export type Made = {
  kind: MakeKind;
  name: string;
  level: MakeLevel;
  path: string;
  text: string;
  problem?: string;
  /** For a tool: whether the owner agreed to the file as it is. */
  tool?: Pick<MadeTool, "key" | "hash" | "state" | "note">;
  /** What it does one after the other, for a tool made of steps. */
  steps?: string[];
  /** A nearer one of the same name is used in its place. */
  replaced?: true;
  /** The only agent that has it, from its own folder. */
  agent?: string;
};

const FOLDERS: Record<MakeKind, Exclude<PlaceKind, "hooks">> = {
  skill: "skills",
  agent: "agents",
  tool: "tools",
  server: "mcp",
};
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const AGENT = "This agent";

const endOf = (kind: MakeKind) => (kind === "server" ? ".json" : ".md");

const fileOf = (kind: MakeKind, folder: string, name: string): string =>
  kind === "skill"
    ? join(folder, name, "SKILL.md")
    : join(folder, `${name}${endOf(kind)}`);

const levelOf = ({ level, label }: Place): MakeLevel =>
  level !== "project"
    ? label === AGENT
      ? "agent"
      : "everywhere"
    : label === "This studio"
      ? "studio"
      : "project";

/** Why a file does not work, or undefined. */
export function problemOf(
  kind: MakeKind,
  name: string,
  text: string,
): string | undefined {
  if (kind === "tool") {
    const tool = parseTool(name, text);
    return "problem" in tool ? tool.problem : undefined;
  }
  if (kind === "server") {
    const server = parseServer(name, text);
    return "problem" in server ? server.problem : undefined;
  }
  if (!NAME.test(name)) return "Its name is lowercase letters, digits and -.";
  const parsed = parseFrontmatter(text);
  if (parsed === undefined)
    return "It does not start with a --- block of fields.";
  if (parsed.fields.name?.trim() !== name)
    return `Its field "name" must be ${name}.`;
  if ((parsed.fields.description ?? "").trim() === "")
    return 'It has no "description": agents choose it by that.';
  if (parsed.body.trim() === "") return "There is nothing under its fields.";
  return undefined;
}

const serviceKey = (id: string, project: string | undefined) =>
  project === undefined ? `mcp:own/${id}` : `mcp:project:${project}/${id}`;

export class Making extends HostPart {
  /** Reads the tools kept as files: the owner's, and one conversation's project's, or every project's without one. */
  async readTools(conversation?: number): Promise<void> {
    const { state } = this.store;
    const project =
      conversation === undefined
        ? undefined
        : projectOf(state, this.store.find(conversation)).project;
    const projects =
      conversation === undefined
        ? state.projects
        : project === undefined
          ? []
          : [project];
    const agents = await this.host.agents.withFolders();
    await this.env.made.read(projects, agents);
    await this.env.servers.read(projects, agents);
  }

  /** The owner's yes to a tool or server with this mark, or the yes taken back; `signIn` is where they sign in first. */
  async allow(
    key: string,
    on: boolean,
    hash: string,
    conversation?: number,
  ): Promise<{ signIn?: string }> {
    await this.readTools();
    if (key.startsWith("mcp:"))
      return this.env.servers.allow(key, on, hash, conversation);
    await this.env.made.allow(key, on, hash);
    await this.readTools();
    return {};
  }

  /**
   * The services with an official MCP server, and which of them the owner connected: for everywhere, or for one project,
   * which has a sign-in of its own.
   */
  async services(project?: string): Promise<ServiceInfo[]> {
    const files = await Promise.all(
      SERVICES.map((one) => this.#service(one, project)),
    );
    const apps = new Map(
      files.flatMap(({ clientId }, at) => {
        const app = SERVICES[at]?.app?.id;
        return app === undefined || clientId === undefined
          ? []
          : [[app, clientId] as const];
      }),
    );
    return SERVICES.map(({ id, name, app, token, always }, at) => ({
      id,
      name,
      connected: files[at]?.connected === true,
      ...given({ app, token, always, clientId: apps.get(app?.id ?? "") }),
    }));
  }

  /** The owner's yes to a service: writes its file as Core has it, and starts the sign-in. */
  async connectService(
    id: string,
    { changes, clientId, secret, project }: ConnectService,
  ): Promise<{ signIn?: string }> {
    const service = SERVICES.find((one) => one.id === id);
    if (service === undefined)
      throw new WorkspaceError(404, `There is no service ${id}.`);
    const {
      path,
      text: before,
      connected,
    } = await this.#service(service, project);
    if (before !== undefined && !connected)
      throw new WorkspaceError(
        409,
        `${path} is for something else: move it first.`,
      );
    const app =
      clientId ??
      (await this.services(project)).find((one) => one.id === id)?.clientId ??
      // One app of the owner's can sign in several accounts.
      (await this.services()).find((one) => one.id === id)?.clientId;
    if (service.app !== undefined && app === undefined)
      throw new WorkspaceError(400, "It needs the client ID of your app.");
    const needs = (service.app ?? service.token)?.secret;
    const { secrets } = this.env;
    if (needs !== undefined && secret !== undefined)
      await secrets?.set(needs, secret);
    if (needs !== undefined && secrets?.values()[needs] === undefined)
      throw new WorkspaceError(400, "It needs the secret.");
    const key = serviceKey(id, project);
    await this.readTools();
    if (connected) await this.env.servers.allow(key, false, "");
    const text = serviceFile(service, { changes, clientId: app });
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
    await this.readTools();
    const found = this.env.servers.get(key);
    // The yes is for this text, not for what someone else wrote there meanwhile.
    if (found.text !== text)
      throw new WorkspaceError(409, "Its file changed meanwhile. Try again.");
    return this.env.servers.allow(key, true, found.hash);
  }

  /** Takes the yes and the sign-in back, and the file away. */
  async disconnectService(id: string, project?: string): Promise<void> {
    const service = SERVICES.find((one) => one.id === id);
    const file = service && (await this.#service(service, project));
    if (file?.connected !== true)
      throw new WorkspaceError(404, "It is not connected.");
    await this.readTools();
    await this.env.servers.allow(serviceKey(id, project), false, "");
    await rm(file.path);
    await this.readTools();
  }

  async #service(
    { id, url }: (typeof SERVICES)[number],
    project: string | undefined,
  ): Promise<{
    path: string;
    text?: string;
    connected: boolean;
    clientId?: string;
  }> {
    const path = join(await this.#serversOf(project), `${id}.json`);
    const text = await readOpen(path).catch(() => undefined);
    if (text === undefined) return { path, connected: false };
    const file = parseServer(id, text);
    if ("problem" in file || file.kind !== "http")
      return { path, text, connected: false };
    return {
      path,
      text,
      connected: new URL(file.config.url).host === new URL(url).host,
      ...given({ clientId: file.config.oauth?.clientId }),
    };
  }

  /** The folder of everywhere's servers, or of a project's own. */
  async #serversOf(project: string | undefined): Promise<string> {
    if (project === undefined) return join(this.store.root(), "mcp");
    const folder = this.store.project(this.store.state, project).folders[0];
    if (folder === undefined)
      throw new WorkspaceError(400, "This project has no folder.");
    const userHome = this.env.agents.userHome ?? homedir();
    const [place] = await projectPlaces("mcp", folder, userHome);
    return place?.path ?? join(folder, ".agents", "mcp");
  }

  #folder(conversation: number): string | undefined {
    const { state } = this.store;
    return projectOf(state, this.store.find(conversation)).project?.folders[0];
  }

  /** With `agent`, only that agent's own folder. */
  async #places(
    kind: MakeKind,
    conversation: number,
    agent: string | undefined,
  ): Promise<Place[]> {
    const userHome = this.env.agents.userHome ?? homedir();
    const folder = this.#folder(conversation);
    if (agent !== undefined) {
      const base = await this.host.agents.folderOf(agent);
      if (kind === "agent")
        throw new WorkspaceError(400, "An agent has no agents of its own.");
      if (base === undefined)
        throw new WorkspaceError(
          400,
          `The agent ${agent} has no folder of its own. Its file has to be at ${join(this.store.root(), "agents", agent, `${agent}.md`)}.`,
        );
      const path = join(base, FOLDERS[kind]);
      return [{ path, base, level: "owner", label: AGENT }];
    }
    return [
      ...(folder === undefined
        ? []
        : await projectPlaces(FOLDERS[kind], folder, userHome)),
      ...ownerPlaces(FOLDERS[kind], this.store.root(), userHome),
    ];
  }

  /** Those of a kind that a conversation could have, nearest first. */
  async list(
    kind: MakeKind,
    conversation: number,
    agent?: string,
  ): Promise<Made[]> {
    const found: Made[] = [];
    const project = projectOf(this.store.state, this.store.find(conversation));
    const { id } = project.project ?? {};
    const tools: (MadeTool & { name: string; tool?: MadeToolFile })[] =
      kind === "server" ? this.env.servers.list(id) : this.env.made.list(id);
    for (const place of await this.#places(kind, conversation, agent))
      for (const entry of (await readdir(place.path).catch(() => [])).sort()) {
        const name =
          kind === "skill" ? entry : entry.slice(0, -endOf(kind).length);
        if (kind !== "skill" && !entry.endsWith(endOf(kind))) continue;
        const path = fileOf(kind, place.path, name);
        const text = await readOpen(path).catch(() => undefined);
        if (text === undefined) continue;
        const tool = tools.find((item) => item.path === path);
        found.push({
          kind,
          name,
          level: levelOf(place),
          path,
          text,
          ...given({
            agent,
            tool,
            steps: tool?.tool?.steps?.map((step) => step.name),
            problem: tool?.problem ?? problemOf(kind, name, text),
          }),
          ...(found.some((item) => item.name === name)
            ? { replaced: true as const }
            : {}),
        });
      }
    return found;
  }

  /** One of these files; the nearest of its name, unless a level is given. */
  async find(
    kind: MakeKind,
    name: string,
    conversation: number,
    level?: MakeLevel,
    agent?: string,
  ): Promise<Made> {
    const all = await this.list(kind, conversation, agent);
    const found = all.find(
      (item) =>
        item.name === name && (level === undefined || item.level === level),
    );
    if (found === undefined)
      throw new WorkspaceError(
        404,
        `There is no ${kind} "${name}"${level === undefined ? "" : ` for ${level}`} among these files. There are: ${all.map((item) => item.name).join(", ") || "none"}.`,
      );
    return found;
  }

  async #at(
    kind: MakeKind,
    name: string,
    conversation: number,
    level: MakeLevel,
    agent: string | undefined,
  ): Promise<string> {
    if (!(kind === "tool" ? TOOL_NAME : NAME).test(name))
      throw new WorkspaceError(
        400,
        kind === "tool"
          ? "A tool's name is lowercase letters, digits and _."
          : "A name is lowercase letters, digits and -.",
      );
    const place = (await this.#places(kind, conversation, agent)).find(
      (item) => levelOf(item) === level,
    );
    if (place === undefined)
      throw new WorkspaceError(
        400,
        level === "studio"
          ? "This conversation is not in a studio's project."
          : "This conversation is in no project with a folder.",
      );
    return fileOf(kind, place.path, name);
  }

  async create(
    kind: MakeKind,
    name: string,
    text: string,
    conversation: number,
    level: MakeLevel,
    agent?: string,
  ): Promise<Made> {
    const path = await this.#at(kind, name, conversation, level, agent);
    this.#check(kind, name, text);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, { flag: "wx" }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
        throw new WorkspaceError(
          409,
          `There is a ${kind} ${name} already, at ${path}. Read it, then update it, or use another name.`,
        );
      },
    );
    await this.#changed(conversation);
    return this.find(kind, name, conversation, level, agent);
  }

  async update(
    made: Made,
    text: string,
    conversation: number,
    agent?: string,
  ): Promise<Made> {
    this.#check(made.kind, made.name, text);
    await writeFile(made.path, text);
    await this.#changed(conversation);
    return this.find(made.kind, made.name, conversation, made.level, agent);
  }

  /** Moves one to another level, a skill with the files beside it. A tool's yes stays behind. */
  async move(
    made: Made,
    level: MakeLevel,
    conversation: number,
    agent?: string,
  ): Promise<Made> {
    const { kind, name } = made;
    const to = await this.#at(kind, name, conversation, level, agent);
    const [from, there] =
      kind === "skill" ? [dirname(made.path), dirname(to)] : [made.path, to];
    if ((await readOpen(to).catch(() => undefined)) !== undefined)
      throw new WorkspaceError(409, `There is one already, at ${to}.`);
    await mkdir(dirname(there), { recursive: true });
    await rename(from, there);
    await this.#changed(conversation);
    return this.find(kind, name, conversation, level, agent);
  }

  async remove(made: Made, conversation: number): Promise<void> {
    await rm(made.kind === "skill" ? dirname(made.path) : made.path, {
      recursive: true,
    });
    await this.#changed(conversation);
    if (made.kind === "agent") await this.host.team.fileGone(made.name);
  }

  #check(kind: MakeKind, name: string, text: string): void {
    const problem = problemOf(kind, name, text);
    if (problem !== undefined) throw new WorkspaceError(400, problem);
  }

  async #changed(conversation: number): Promise<void> {
    this.host.skills.refreshSkills();
    this.host.agents.refreshAgents();
    await this.readTools(conversation);
  }
}
