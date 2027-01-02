// The hooks people add, run at their moment in a conversation (docs/develop/hooks.md). `run` is the one way in: it finds
// the hooks that are on for that moment, runs them in turn, each on what the one before left, and puts together what
// they want. A hook that fails or is late is written down and changes nothing.
import { join } from "node:path";
import {
  type AskQuestion,
  type HookEvent,
  type HookInfo,
  type HookList,
  HookName,
  type HookRun,
  type HookSample,
  type Project,
  type TryHook,
} from "@workstation/protocol";
import type { Hook } from "../../agent/hooks/file.ts";
import {
  type Effects,
  type HookInput,
  runHook,
} from "../../agent/hooks/run.ts";
import {
  type FoundHook,
  type HookPlace,
  hookName,
  nearestOf,
} from "../../agent/hooks/service.ts";
import { maskSecrets } from "../../base/secrets/store.ts";
import { messageOf } from "../../base/shared/errors.ts";
import { isCallOf } from "../../base/shared/renamed-tools.ts";
import { switchAt } from "../../base/shared/switches.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { HostPart } from "../host/part.ts";
import { folderFor, projectOf } from "../workspace/workspace.ts";
import { argumentsOf, type Step, stepsIn } from "./hook-steps.ts";

/** What the hooks of one moment want together. */
type HooksSay = {
  add: string[];
  change?: string | Record<string, unknown>;
  stop?: string;
  ask?: string;
  /** The hooks that changed or stopped it. */
  by: string[];
};

/** Where a switch counts; everywhere without either. */
type HookWhere = { project?: string; conversation?: number };

type Levels = Parameters<typeof switchAt>[1];

const SAMPLE_CONVERSATIONS = 8;
const SAMPLES = 30;

export class OwnerHooks extends HostPart {
  /** A helper's conversation: its answer goes to the agent that started it, and it cannot ask the person. */
  isHelper(id: number): boolean {
    const stored = this.store.find(id);
    return stored === undefined || stored.workerOf !== undefined;
  }

  /** Where a conversation's project hooks are; `cwd` places a helper that has no record of its own. */
  #place(id: number | undefined, cwd?: string): HookPlace | undefined {
    const { state } = this.store;
    const stored = id === undefined ? undefined : this.store.find(id);
    const folder =
      stored === undefined ? cwd : (folderFor(state, stored) ?? cwd);
    if (folder === undefined) return undefined;
    const project =
      (stored === undefined ? undefined : projectOf(state, stored).project) ??
      state.projects.find((item) =>
        item.folders.some(
          (path) => folder === path || folder.startsWith(`${path}/`),
        ),
      );
    return project === undefined
      ? { key: folder, name: folder, folder }
      : { key: `project:${project.id}`, name: project.name, folder };
  }

  async #ready(
    event: HookEvent,
    id: number,
    cwd?: string,
    tool?: string,
    args?: unknown,
  ): Promise<(FoundHook & { hook: Hook })[]> {
    const found = await this.env.hooks.scan(this.#place(id, cwd));
    return this.#running(found, this.#levels(id, cwd)).filter(
      (item): item is FoundHook & { hook: Hook } =>
        "event" in item.hook &&
        item.hook.event === event &&
        (tool === undefined ||
          item.hook.tools.length === 0 ||
          item.hook.tools.some((name) => isCallOf(name, tool, args))),
    );
  }

  /**
   * Those that run: agreed to, switched on, and the nearest of their name. One that is off or not agreed to takes no
   * other's place, so a cloned project cannot stop a hook of the owner's by its name.
   */
  #running(found: readonly FoundHook[], levels: Levels): FoundHook[] {
    const on = found.filter((item) => this.#on(item, levels));
    const nearest = nearestOf(on);
    return on.filter((item) => nearest.get(hookName(item.key)) === item);
  }

  #on(item: FoundHook, levels: Levels): boolean {
    return (
      this.env.hooks.state(item) === "on" &&
      switchAt(hookName(item.key), levels, true, "hook").enabled
    );
  }

  /** The switches of a conversation's hooks; a helper without a record of its own has its folder's project's. */
  #levels(id: number, cwd?: string): Levels {
    const { state } = this.store;
    const key = this.#place(id, cwd)?.key;
    return {
      defaults: state.hooks,
      project: state.projects.find((item) => `project:${item.id}` === key)
        ?.hooks,
      conversation: this.store.find(id)?.hooks,
    };
  }

  /** Each as it is with these switches. */
  #infos(found: readonly FoundHook[], levels: Levels): HookInfo[] {
    const nearest = nearestOf(this.#running(found, levels));
    return found.map((item) => {
      const info = this.env.hooks.info(item);
      const winner = nearest.get(info.name);
      const on = this.#on(item, levels);
      return {
        ...info,
        ...(info.state === "on" && !on ? { state: "off" as const } : {}),
        ...(on && winner !== undefined && winner !== item
          ? { replacedBy: winner.path }
          : {}),
      };
    });
  }

  /** Runs what is on for this moment; undefined when nothing is, or nothing wants anything. */
  async run(
    event: HookEvent,
    id: number,
    step: Step,
    options: {
      cwd?: string;
      signal?: AbortSignal | undefined;
      /** A step of a helper inside Claude Code, which has no conversation of its own. */
      helper?: boolean;
    } = {},
  ): Promise<HooksSay | undefined> {
    // Read first: a conversation that ends may be gone by the time its hooks run.
    const about = {
      ...this.#about(event, id, options.cwd),
      ...(options.helper === true ? { helper: true as const } : {}),
    };
    const ready = await this.#ready(
      event,
      id,
      options.cwd,
      step.tool,
      step.arguments,
    ).catch((error: unknown) => {
      this.env.log.warn("could not read the hooks", { error });
      return [];
    });
    if (ready.length === 0) return undefined;
    const say: HooksSay = { add: [], by: [] };
    const asks: string[] = [];
    // Hooks run before Core hides the secrets in a result, and a hook is anybody's program.
    let current =
      step.result === undefined
        ? step
        : {
            ...step,
            result: maskSecrets(
              step.result,
              this.env.secrets?.allValues() ?? {},
            ),
          };
    for (const found of ready) {
      const input = { ...about, ...current };
      const at = Date.now();
      let effects: Effects = {};
      let failed: string | undefined;
      try {
        effects = await this.#one(found, input, id, options.signal);
        // Text where arguments go, or the other way round.
        if (
          effects.change !== undefined &&
          (typeof effects.change === "string") !== (event !== "before-tool")
        )
          throw new Error(
            `"change" on ${event} is ${event === "before-tool" ? "the new arguments" : "the new text"}.`,
          );
      } catch (error) {
        effects = {};
        failed = messageOf(error);
      }
      this.env.hooks.record({
        ...summary(effects, failed),
        at,
        ms: Date.now() - at,
        hook: found.key,
        event,
        conversationId: id,
      });
      if (effects.change !== undefined || effects.stop !== undefined)
        say.by.push(found.key);
      if (effects.add !== undefined) say.add.push(effects.add);
      if (effects.change !== undefined) {
        say.change = effects.change;
        current =
          typeof effects.change === "string"
            ? event === "after-tool"
              ? { ...current, result: effects.change }
              : { ...current, text: effects.change }
            : { ...current, arguments: effects.change };
      }
      if (effects.ask !== undefined) asks.push(effects.ask);
      if (effects.stop !== undefined) {
        say.stop = effects.stop;
        break;
      }
    }
    if (asks.length > 0) say.ask = asks.join("\n");
    return say.add.length > 0 ||
      say.change !== undefined ||
      say.stop !== undefined ||
      say.ask !== undefined
      ? say
      : undefined;
  }

  /** Whether any hook is on for this moment of a conversation. */
  async any(
    event: HookEvent,
    id: number,
    tool: string,
    cwd: string,
  ): Promise<boolean> {
    return (await this.#ready(event, id, cwd, tool).catch(() => [])).length > 0;
  }

  /** Writes down that a result was not changed itself: the agent read the old one too. */
  onlyBeside(by: readonly string[], id: number): void {
    for (const hook of by)
      this.env.hooks.record({
        ...{ hook, event: "after-tool", at: Date.now(), ms: 0 },
        conversationId: id,
        effect: "failed",
        text: "The program that answers cannot change this result. The agent read it, and then what you put in its place.",
      });
  }

  /** Where a step happens, for its hooks. */
  #about(event: HookEvent, id: number, cwd: string | undefined): HookInput {
    const stored = this.store.find(id);
    const place = this.#place(id, cwd);
    return {
      event,
      conversation: {
        id,
        ...(stored === undefined ? {} : { title: stored.title }),
        ...(place === undefined || place.key === place.folder
          ? {}
          : { project: place.name }),
      },
      ...(place === undefined ? {} : { folder: place.folder }),
      ...(this.isHelper(id) ? { helper: true as const } : {}),
    };
  }

  #one(
    { hook, base }: FoundHook & { hook: Hook },
    input: HookInput,
    id: number | undefined,
    signal?: AbortSignal,
  ): Promise<Effects> {
    return runHook(hook, input, {
      cwd: base ?? input.folder ?? this.store.root(),
      decide: (asked) => this.host.background.decide(id, asked),
      signal,
    });
  }

  /** Before a call sleeps on the owner's answer to a hook: what its card says. */
  asks(id: number, callId: string, question: AskQuestion): void {
    this.host.questions.asks(id, callId, question, "hook");
  }

  /** The hooks of one project's folder. */
  async #theirs({ id, name, folders }: Project): Promise<FoundHook[]> {
    const [folder] = folders;
    if (folder === undefined) return [];
    const key = `project:${id}`;
    const found = await this.env.hooks.scan({ key, name, folder });
    return found.filter((item) => item.key.startsWith(`${key}/`));
  }

  /** The owner's hooks and the studios', with every project's, or with one's as it has them. */
  async list(projectId?: string): Promise<HookList> {
    const { hooks } = this.env;
    const { state } = this.store;
    const own = await hooks.scan();
    const defaults = state.hooks;
    if (projectId !== undefined) {
      const project = this.store.project(state, projectId);
      const here = [...own, ...(await this.#theirs(project))];
      return {
        folder: hooks.folder,
        hooks: this.#infos(here, { defaults, project: project.hooks }).map(
          (info, index) => ({
            ...info,
            everywhere: this.#on(here[index] as FoundHook, { defaults }),
          }),
        ),
      };
    }
    const theirs = await Promise.all(
      state.projects.map(async (project) =>
        this.#infos(await this.#theirs(project), {
          defaults,
          project: project.hooks,
        }),
      ),
    );
    return {
      folder: hooks.folder,
      hooks: [...this.#infos(own, { defaults }), ...theirs.flat()],
    };
  }

  async find(key: string, near?: number): Promise<FoundHook> {
    const places =
      near === undefined
        ? []
        : await this.env.hooks.scan(this.#place(near)).catch(() => []);
    const all = async () => [
      ...(await this.env.hooks.scan()),
      ...(
        await Promise.all(
          this.store.state.projects.map((project) => this.#theirs(project)),
        )
      ).flat(),
    ];
    const found = [...places, ...(await all())].find(
      (item) => item.key === key,
    );
    if (found === undefined) throw new WorkspaceError(404, "No such hook.");
    return found;
  }

  /**
   * Switches a hook, everywhere or in one place. On is also the owner's yes to the file with this fingerprint: one that
   * was off everywhere and is agreed to for one place stays off everywhere else. Null follows the level below again.
   */
  async switch(
    key: string,
    on: boolean | null,
    hash: string,
    where: HookWhere = {},
    near?: number,
  ): Promise<void> {
    const { hooks } = this.env;
    const { switches } = this.host;
    hooks.refresh();
    const found = await this.find(key, near);
    const name = hookName(key);
    const agreed = hooks.state(found) === "on";
    // A project's own hook is nowhere else, so "everywhere" is that project.
    const home = /^project:(.+)\//.exec(key)?.[1];
    const everywhere = key.startsWith("own/") || key.startsWith("studio:");
    if (where.project !== undefined || where.conversation !== undefined) {
      if (on === true && !agreed) {
        if (everywhere)
          await switches.setDefaultSwitches("hooks", { [name]: false });
        await hooks.switch(found, true, hash);
      }
      if (where.conversation !== undefined)
        await switches.setConversationSwitches(where.conversation, "hooks", {
          [name]: on,
        });
      else if (where.project !== undefined)
        await switches.setProjectSwitches(where.project, "hooks", {
          [name]: on,
        });
      return;
    }
    if (on === true) {
      await hooks.switch(found, true, hash);
      if (everywhere)
        await switches.setDefaultSwitches("hooks", { [name]: null });
      else if (home !== undefined)
        await switches.setProjectSwitches(home, "hooks", { [name]: true });
      return;
    }
    // A place that has it on by itself keeps it, and the yes with it.
    if (everywhere && this.#wanted(name)) {
      await switches.setDefaultSwitches("hooks", { [name]: false });
      return;
    }
    await hooks.switch(found, false, hash);
    if (everywhere)
      await switches.setDefaultSwitches("hooks", { [name]: null });
    else if (home !== undefined)
      await switches.setProjectSwitches(home, "hooks", { [name]: null });
  }

  /** Whether a project or conversation switched a hook of this name on for itself. */
  #wanted(name: string): boolean {
    const { projects, conversations } = this.store.state;
    return [...projects, ...conversations].some(
      (item) => item.hooks?.[name] === true,
    );
  }

  /** The hooks a conversation has: the owner's, the studios' and those of its folder. */
  async near(id: number): Promise<HookInfo[]> {
    this.env.hooks.refresh();
    return this.#infos(
      await this.env.hooks.scan(this.#place(id)),
      this.#levels(id),
    );
  }

  /** One hook as it is now, for the conversation `id`. */
  async look(
    key: string,
    id: number,
  ): Promise<HookInfo & { runsCommand: boolean }> {
    const here = (await this.near(id)).find((item) => item.key === key);
    const found = await this.find(key, id);
    return {
      ...(here ?? this.env.hooks.info(found)),
      runsCommand: "action" in found.hook && found.hook.action === "command",
    };
  }

  /** Writes a hook, off: the owner's own, or one of the conversation's folder. */
  async create(
    id: number,
    name: string,
    text: string,
    forProject: boolean,
  ): Promise<HookInfo> {
    const named = HookName.safeParse(name);
    if (!named.success)
      throw new WorkspaceError(
        400,
        "Give it a name of lowercase letters, digits and -.",
      );
    const place = forProject ? this.#place(id) : undefined;
    if (forProject && place === undefined)
      throw new WorkspaceError(400, "This conversation has no project folder.");
    await (place === undefined
      ? this.env.hooks.write(name, text)
      : this.env.hooks.write(
          name,
          text,
          join(place.folder, ".agents", "hooks"),
          place.key,
        ));
    return this.look(`${place?.key ?? "own"}/${name}`, id);
  }

  /** An agent's test: on what it gives, or on the latest step the hook would have seen. */
  async test(key: string, id: number, given?: string): Promise<HookRun> {
    const { hook } = await this.find(key, id);
    if ("problem" in hook) throw new WorkspaceError(400, hook.problem);
    if (given === undefined) {
      const samples = await this.samples(hook.event);
      const latest =
        samples.find(({ input }) => aboutTool(hook, input)) ?? undefined;
      if (latest === undefined)
        throw new WorkspaceError(
          400,
          "Nothing it would have seen has happened yet: give input.",
        );
      return this.try({ key, input: latest.input }, id);
    }
    const input =
      hook.event === "before-tool" || hook.event === "after-tool"
        ? argumentsOf(given)
        : { text: given };
    return this.try(
      {
        key,
        input: {
          ...(input as Record<string, unknown>),
          conversation: { id },
        },
      },
      id,
    );
  }

  /** Runs a hook on a step that is over, and says what it would have done. Nothing else happens. */
  async try({ key, input }: TryHook, near?: number): Promise<HookRun> {
    const found = await this.find(key, near);
    const { hook } = found;
    if ("problem" in hook) throw new WorkspaceError(400, hook.problem);
    const { conversation: about, ...step } = input as HookInput;
    const at = Date.now();
    let effects: Effects = {};
    let failed: string | undefined;
    try {
      effects = await this.#one(
        { ...found, hook },
        {
          ...(about === undefined
            ? {}
            : this.#about(hook.event, about.id, undefined)),
          ...step,
          event: hook.event,
        },
        about?.id,
      );
    } catch (error) {
      failed = messageOf(error);
    }
    const run = {
      ...summary(effects, failed),
      at,
      ms: Date.now() - at,
      hook: key,
      event: hook.event,
      ...(about === undefined ? {} : { conversationId: about.id }),
      tried: true,
    };
    this.env.hooks.record(run);
    return { ...run, id: 0 };
  }

  /** What happened lately that a hook on this moment would have seen, newest first. */
  async samples(event: HookEvent): Promise<HookSample[]> {
    const recent = [...this.store.state.conversations]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, SAMPLE_CONVERSATIONS);
    const samples: HookSample[] = [];
    for (const { id, title } of recent) {
      if (samples.length >= SAMPLES) break;
      const { items } = await this.host.channels.page(id, undefined, 40);
      for (const step of stepsIn(event, items).reverse())
        samples.push({
          id: `${id}:${step.id}`,
          label: step.label.replace(/\s+/g, " ").slice(0, 120),
          input: { ...step.input, conversation: { id, title } },
        });
    }
    return samples.slice(0, SAMPLES);
  }
}

/** Whether a step is one of the tools a hook is for. */
const aboutTool = (hook: Hook, input: Record<string, unknown>): boolean =>
  hook.tools.length === 0 ||
  hook.tools.some((name) =>
    isCallOf(name, String(input.tool), input.arguments),
  );

function summary(
  effects: Effects,
  failed: string | undefined,
): Pick<HookRun, "effect" | "text"> {
  if (failed !== undefined) return { effect: "failed", text: failed };
  for (const effect of ["stop", "ask", "change", "add"] as const) {
    const text = effects[effect];
    if (text !== undefined)
      return {
        effect,
        text: (typeof text === "string" ? text : JSON.stringify(text)).slice(
          0,
          500,
        ),
      };
  }
  return { effect: "none" };
}
