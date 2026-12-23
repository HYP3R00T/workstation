// What agents and the owner make as files: skills, personas and tools, each at the level it is for. Everywhere is the
// owner's folder; a project's are in its `.agents`, a studio's in its own folder. docs/designs/agents.md, "Places".
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { MadeTool } from "@workstation/protocol";
import { readOpen } from "../../fence/guard.ts";
import { given } from "../../shared/given.ts";
import {
  ownerPlaces,
  type Place,
  type PlaceKind,
  projectPlaces,
} from "../../shared/places.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { parseFrontmatter } from "../../skills/frontmatter.ts";
import {
  type MadeToolFile,
  parseTool,
  TOOL_NAME,
} from "../../tools/made/file.ts";
import { parseServer } from "../../tools/server/file.ts";
import { projectOf } from "../workspace.ts";
import { HostPart } from "./part.ts";

export type MakeKind = "skill" | "persona" | "tool" | "server";
export type MakeLevel = "everywhere" | "project" | "studio";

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
};

const FOLDERS: Record<MakeKind, Exclude<PlaceKind, "hooks">> = {
  skill: "skills",
  persona: "agents",
  tool: "tools",
  server: "mcp",
};
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const endOf = (kind: MakeKind) => (kind === "server" ? ".json" : ".md");

const fileOf = (kind: MakeKind, folder: string, name: string): string =>
  kind === "skill"
    ? join(folder, name, "SKILL.md")
    : join(folder, `${name}${endOf(kind)}`);

const levelOf = ({ level, label }: Place): MakeLevel =>
  level !== "project"
    ? "everywhere"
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
    await this.env.made.read(projects);
    await this.env.servers.read(projects);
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

  #folder(conversation: number): string | undefined {
    const { state } = this.store;
    return projectOf(state, this.store.find(conversation)).project?.folders[0];
  }

  async #places(kind: MakeKind, conversation: number): Promise<Place[]> {
    const userHome = this.env.agents.userHome ?? homedir();
    const folder = this.#folder(conversation);
    return [
      ...(folder === undefined
        ? []
        : await projectPlaces(FOLDERS[kind], folder, userHome)),
      ...ownerPlaces(FOLDERS[kind], this.store.root(), userHome),
    ];
  }

  /** Those of a kind that a conversation could have, nearest first. */
  async list(kind: MakeKind, conversation: number): Promise<Made[]> {
    const found: Made[] = [];
    const project = projectOf(this.store.state, this.store.find(conversation));
    const { id } = project.project ?? {};
    const tools: (MadeTool & { name: string; tool?: MadeToolFile })[] =
      kind === "server" ? this.env.servers.list(id) : this.env.made.list(id);
    for (const place of await this.#places(kind, conversation))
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
  ): Promise<Made> {
    const all = await this.list(kind, conversation);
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
  ): Promise<string> {
    if (!(kind === "tool" ? TOOL_NAME : NAME).test(name))
      throw new WorkspaceError(
        400,
        kind === "tool"
          ? "A tool's name is lowercase letters, digits and _."
          : "A name is lowercase letters, digits and -.",
      );
    const place = (await this.#places(kind, conversation)).find(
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
  ): Promise<Made> {
    const path = await this.#at(kind, name, conversation, level);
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
    return this.find(kind, name, conversation, level);
  }

  async update(made: Made, text: string, conversation: number): Promise<Made> {
    this.#check(made.kind, made.name, text);
    await writeFile(made.path, text);
    await this.#changed(conversation);
    return this.find(made.kind, made.name, conversation, made.level);
  }

  /** Moves one to another level, a skill with the files beside it. A tool's yes stays behind. */
  async move(
    made: Made,
    level: MakeLevel,
    conversation: number,
  ): Promise<Made> {
    const { kind, name } = made;
    const to = await this.#at(kind, name, conversation, level);
    const [from, there] =
      kind === "skill" ? [dirname(made.path), dirname(to)] : [made.path, to];
    if ((await readOpen(to).catch(() => undefined)) !== undefined)
      throw new WorkspaceError(409, `There is one already, at ${to}.`);
    await mkdir(dirname(there), { recursive: true });
    await rename(from, there);
    await this.#changed(conversation);
    return this.find(kind, name, conversation, level);
  }

  async remove(made: Made, conversation: number): Promise<void> {
    await rm(made.kind === "skill" ? dirname(made.path) : made.path, {
      recursive: true,
    });
    await this.#changed(conversation);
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
