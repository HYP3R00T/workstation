// The tools people and agents make: files in `tools/`, read before each answer and offered like Workstation's own once
// the owner agreed to the file exactly as it is. The owner's are in every project, and a project's or a studio's only
// there; of two with one name the nearest is the one. A file that changed waits for a new yes. See docs/develop/agents.md.
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { MadeTool } from "@workstation/protocol";
import { fingerprint } from "../../../base/shared/fingerprint.ts";
import { given } from "../../../base/shared/given.ts";
import type { StudioRoots } from "../../../base/shared/studio-roots.ts";
import { WorkspaceError } from "../../../base/shared/workspace-error.ts";
import type { Yeses } from "../../../base/storage/yeses.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolRegistration,
} from "../../../models/engine/durable.ts";
import { unsafe } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { readOpen } from "../../../safety/fence/guard.ts";
import type { ToolCatalog } from "../catalog.ts";
import { type MadeToolFile, parseTool } from "./file.ts";
import { runSteps } from "./flow.ts";
import { runTool, type ToolRun } from "./run.ts";
import {
  onlyFor,
  type Scope,
  scopes,
  type ToolAgent,
  type ToolProject,
} from "./scopes.ts";

type FoundTool = MadeTool & { name: string; tool?: MadeToolFile };

type Options = {
  /** The owner's folder. */
  owner: string;
  userHome?: string | undefined;
  studios?: StudioRoots | undefined;
  yeses: Yeses;
  catalog: ToolCatalog;
  /** Where a conversation works, and the secrets its commands get. */
  folderOf: (conversation: number) => string | undefined;
  secrets: (conversation: number) => Readonly<Record<string, string>>;
};

const GROUP = "made";

/** The group with no tools yet: its place is before every project's, so that theirs win. */
export const madeGroup = (
  found: readonly FoundTool[] = [],
  {
    from,
    name: whose,
    projectId,
    agent,
  }: Pick<Scope, "from" | "name" | "projectId" | "agent"> = {
    from: "own",
  },
  run?: (
    found: FoundTool,
    input: Record<string, unknown>,
    api: ToolExecutionApi,
    context: Context,
  ) => ReturnType<ToolRegistration["execute"]>,
): ToolGroupEntry => {
  const id = from === "own" ? GROUP : `${GROUP}:${from}`;
  const registrations = found.flatMap((item) => {
    const { tool } = item;
    if (tool === undefined || item.state !== "on" || run === undefined)
      return [];
    return [
      defineTool({
        name: tool.name,
        // However many there are, only their names are sent.
        deferred: true,
        description: tool.description,
        parameters: unsafe<Record<string, unknown>>(tool.parameters),
        // Steps go on after a restart; how far a script came nobody knows.
        replay: tool.steps === undefined ? "unsafe" : "safe",
        // One that starts itself would never end.
        ...(tool.steps === undefined ? {} : { callers: ["model"] as const }),
        execute: async (args, api, context) => run(item, args, api, context),
      }),
    ];
  });
  return {
    id,
    name: whose === undefined ? "Your tools" : `${whose}'s tools`,
    description:
      agent !== undefined
        ? `Only for the agent ${agent}.`
        : projectId === undefined
          ? "Made here, for every project."
          : "Made for this project.",
    kind: "made",
    needsFolder: false,
    ...onlyFor({ projectId, agent }),
    tools: found.map(({ name, tool, ...made }) => ({
      name,
      label: tool?.label ?? name,
      description: tool?.description ?? "",
      enabledByDefault: true,
      made,
      ...given({ card: tool?.card, parameters: tool?.parameters }),
    })),
    changes: Object.fromEntries(
      registrations.map(({ name }) => [name, "folder" as const]),
    ),
    // A script may change anything. Steps are mostly the work of agents, who work side by side.
    inOrder: found.flatMap(({ name, tool }) =>
      tool?.steps === undefined ? [name] : [],
    ),
    extension: defineExtension({
      name: `workstation-${id}`,
      tools: registrations,
    }),
    registrations,
  };
};

export class MadeTools {
  readonly #options: Options;
  readonly #groups = new Map<string, { mark: string; found: FoundTool[] }>();

  constructor(options: Options) {
    this.#options = options;
  }

  /** Reads the owner's tools, the studios' and those of `projects`, and offers what changed from the next step on. */
  async read(
    projects: readonly ToolProject[] = [],
    agents: readonly ToolAgent[] = [],
  ): Promise<void> {
    const { owner, userHome = homedir(), studios } = this.#options;
    const here = await scopes(
      "tools",
      { owner, userHome, studios },
      projects,
      agents,
    );
    for (const from of this.#groups.keys())
      if (
        /^(studio|agent):/.test(from) &&
        !here.some((scope) => scope.from === from)
      )
        await this.#offer({ from, folders: [] });
    for (const scope of here) await this.#offer(scope);
  }

  /** The owner's, those studios and agents have, and a project's. */
  list(projectId?: string): FoundTool[] {
    return [...this.#groups].flatMap(([from, { found }]) =>
      from.startsWith("project:") && from !== `project:${projectId}`
        ? []
        : found,
    );
  }

  get(key: string): FoundTool {
    const found = [...this.#groups.values()]
      .flatMap((group) => group.found)
      .find((item) => item.key === key);
    if (found === undefined)
      throw new WorkspaceError(404, `There is no tool ${key}.`);
    return found;
  }

  /** The owner's yes to a file with this mark, or the yes taken back. The caller reads before and after. */
  async allow(key: string, on: boolean, hash: string): Promise<void> {
    const found = this.get(key);
    if (on && found.problem !== undefined)
      throw new WorkspaceError(400, found.problem);
    if (on && found.hash !== hash)
      throw new WorkspaceError(
        409,
        "The tool changed meanwhile. Read it again, then allow it.",
      );
    await this.#options.yeses.set(
      key,
      on ? hash : undefined,
      on ? found.text : "",
    );
  }

  /** Runs a tool as an agent in that conversation would. */
  run = async (
    { path, tool }: FoundTool,
    input: Record<string, unknown>,
    conversation: number,
    signal?: AbortSignal,
  ): Promise<ToolRun> => {
    if (tool === undefined) return { text: "It cannot run.", failed: true };
    const missing = tool.parameters.required.filter(
      (name) => input[name] === undefined,
    );
    if (missing.length > 0)
      return { text: `It needs ${missing.join(", ")}.`, failed: true };
    return runTool(tool, input, {
      path,
      cwd: this.#options.folderOf(conversation) ?? this.#options.owner,
      env: this.#options.secrets(conversation),
      signal,
    });
  };

  /** Runs it for an agent, once more only as the owner agreed to it: a step before may have changed a file. */
  #runAgreed: Parameters<typeof madeGroup>[2] = async (
    found,
    input,
    api,
    context,
  ) => {
    const said = ({ text, failed }: ToolRun) => ({
      output: [{ type: "text" as const, text }],
      ...(failed ? { isError: true as const } : {}),
    });
    // A run of steps ends with the file it began with, whatever happens to that meanwhile.
    const begun = await api.memo<string>("file", context);
    if (begun === undefined) {
      const from = found.key.slice(0, -found.name.length - 1);
      const now = await this.#one(from, found.name, found.path);
      if (now.state !== "on")
        return said({
          text: "Its file changed since the person agreed to it. Ask them again with make, allow.",
          failed: true,
        });
      if (now.tool?.steps === undefined)
        return said(
          await this.run(
            now,
            input,
            Number(api.conversationId),
            context.abortSignal,
          ),
        );
      await api.memo("file", now.text, context);
      return runSteps(now.tool.steps, input, api, context);
    }
    const tool = parseTool(found.name, begun);
    return "problem" in tool || tool.steps === undefined
      ? said({ text: "Its file cannot be read any more.", failed: true })
      : runSteps(tool.steps, input, api, context);
  };

  async #offer(scope: Scope): Promise<void> {
    const { from, folders } = scope;
    const found: FoundTool[] = [];
    for (const path of folders)
      for (const file of (await readdir(path).catch(() => [])).sort()) {
        const name = file.slice(0, -3);
        // The nearest folder's tool of a name is the one.
        if (file.endsWith(".md") && !found.some((item) => item.name === name))
          found.push(await this.#one(from, name, join(path, file)));
      }
    const mark = JSON.stringify([
      scope.name,
      found.map(({ key, path, hash, state }) => [key, path, hash, state]),
    ]);
    const before = this.#groups.get(from);
    if (before?.mark === mark || (before === undefined && found.length === 0))
      return;
    this.#groups.set(from, { mark, found });
    this.#options.catalog.add(madeGroup(found, scope, this.#runAgreed));
  }

  async #one(from: string, name: string, path: string): Promise<FoundTool> {
    const text = await readOpen(path).catch(() => "");
    const tool = parseTool(name, text);
    const problem =
      "problem" in tool ? tool.problem : this.#options.catalog.taken(name);
    const folder = dirname(path);
    const key = `${from}/${name}`;
    const hash = await fingerprint(
      text,
      "problem" in tool
        ? undefined
        : tool.body.replaceAll(/\$\{?TOOL_DIR\}?/g, folder),
      folder,
    );
    return {
      key,
      name,
      path,
      text,
      hash,
      state:
        problem === undefined ? this.#options.yeses.state(key, hash) : "off",
      ...given({ problem }),
      ...("problem" in tool ? {} : { tool }),
    };
  }
}
