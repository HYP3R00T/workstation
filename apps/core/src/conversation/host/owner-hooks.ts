// The hooks people add, run at their moment in a conversation (docs/designs/hooks.md). `run` is the one way in: it finds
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
  type Item,
  questionKey,
  type TryHook,
} from "@workstation/protocol";
import type { Hook } from "../../hooks/file.ts";
import { type Effects, type HookInput, runHook } from "../../hooks/run.ts";
import type { FoundHook, HookPlace } from "../../hooks/service.ts";
import { messageOf } from "../../shared/errors.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { HOOK_ASK } from "../../tools/ask.ts";
import { folderFor, projectOf } from "../workspace.ts";
import { HostPart } from "./part.ts";

/** What the hooks of one moment want together. */
export type HooksSay = {
  add: string[];
  change?: string | Record<string, unknown>;
  stop?: string;
  ask?: string;
};

type Step = Omit<HookInput, "event" | "conversation" | "folder" | "helper">;

const SAMPLE_CONVERSATIONS = 8;
const SAMPLES = 30;

export class OwnerHooks extends HostPart {
  /** What a call waits on the owner for, until its record is stored. */
  readonly #asking = new Map<string, AskQuestion>();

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
  ): Promise<(FoundHook & { hook: Hook })[]> {
    const found = await this.env.hooks.scan(this.#place(id, cwd));
    return found.filter(
      (item): item is FoundHook & { hook: Hook } =>
        "event" in item.hook &&
        item.hook.event === event &&
        (tool === undefined ||
          item.hook.tools.length === 0 ||
          item.hook.tools.includes(tool)) &&
        this.env.hooks.state(item) === "on",
    );
  }

  /** Runs what is on for this moment; undefined when nothing is, or nothing wants anything. */
  async run(
    event: HookEvent,
    id: number,
    step: Step,
    options: { cwd?: string; signal?: AbortSignal | undefined } = {},
  ): Promise<HooksSay | undefined> {
    // Read first: a conversation that ends may be gone by the time its hooks run.
    const about = this.#about(event, id, options.cwd);
    const ready = await this.#ready(event, id, options.cwd, step.tool).catch(
      (error: unknown) => {
        this.env.log.warn("could not read the hooks", { error });
        return [];
      },
    );
    if (ready.length === 0) return undefined;
    const say: HooksSay = { add: [] };
    const asks: string[] = [];
    let current = step;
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

  /** The question a call waits on because of a hook, by the call's own id. */
  question(id: number, callId: string): AskQuestion | undefined {
    const key = questionKey({
      conversationId: id,
      callId: `${callId}${HOOK_ASK}`,
    });
    const stored = (this.store.state.questions ?? []).find(
      (item) => item.key === key,
    );
    if (stored === undefined) return this.#asking.get(key);
    this.#asking.delete(key);
    return stored.resolution === undefined ? stored.question : undefined;
  }

  /** Before a call sleeps on the owner's answer: what its card says. */
  asks(id: number, callId: string, question: AskQuestion): void {
    this.#asking.set(
      questionKey({ conversationId: id, callId: `${callId}${HOOK_ASK}` }),
      question,
    );
  }

  /** The owner's hooks, the studios' and every project's. */
  async #all(): Promise<FoundHook[]> {
    const { hooks } = this.env;
    const own = await hooks.scan();
    const places = this.store.state.projects.flatMap((project) => {
      const folder = project.folders[0];
      return folder === undefined
        ? []
        : [{ key: `project:${project.id}`, name: project.name, folder }];
    });
    const theirs = await Promise.all(
      places.map(async (place) =>
        (await hooks.scan(place)).filter((item) =>
          item.key.startsWith(`${place.key}/`),
        ),
      ),
    );
    return [...own, ...theirs.flat()];
  }

  async list(): Promise<HookList> {
    const { hooks } = this.env;
    return {
      folder: hooks.folder,
      hooks: (await this.#all()).map((item) => hooks.info(item)),
    };
  }

  async find(key: string, near?: number): Promise<FoundHook> {
    const places =
      near === undefined
        ? []
        : await this.env.hooks.scan(this.#place(near)).catch(() => []);
    const found = [...places, ...(await this.#all())].find(
      (item) => item.key === key,
    );
    if (found === undefined) throw new WorkspaceError(404, "No such hook.");
    return found;
  }

  async switch(
    key: string,
    on: boolean,
    hash: string,
    near?: number,
  ): Promise<void> {
    this.env.hooks.refresh();
    await this.env.hooks.switch(await this.find(key, near), on, hash);
  }

  /** The hooks a conversation has: the owner's and those of its folder. */
  async near(id: number): Promise<HookInfo[]> {
    this.env.hooks.refresh();
    const found = await this.env.hooks.scan(this.#place(id));
    return found.map((item) => this.env.hooks.info(item));
  }

  /** One hook as it is now, for the conversation `id`. */
  async look(
    key: string,
    id: number,
  ): Promise<HookInfo & { runsCommand: boolean }> {
    this.env.hooks.refresh();
    const found = await this.find(key, id);
    return {
      ...this.env.hooks.info(found),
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
  hook.tools.length === 0 || hook.tools.includes(String(input.tool));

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

/** The steps in a page of a conversation that a moment is about. */
function stepsIn(
  event: HookEvent,
  items: readonly Item[],
): { id: number; label: string; input: Step }[] {
  if (event === "before-tool" || event === "after-tool") {
    const calls = new Map<string, { name: string; args: unknown }>();
    for (const item of items)
      if (item.kind === "assistant")
        for (const block of item.blocks)
          if (block.type === "toolCall")
            calls.set(block.callId, {
              name: block.name,
              args: argumentsOf(block.arguments.text),
            });
    return items.flatMap((item) => {
      if (item.kind !== "toolResult") return [];
      const call = calls.get(item.callId);
      if (call === undefined) return [];
      const args = call.args as Record<string, unknown>;
      return [
        {
          id: item.id,
          label: `${call.name} ${JSON.stringify(args)}`,
          input: {
            tool: call.name,
            arguments: args,
            ...(event === "after-tool"
              ? {
                  result: item.output.text,
                  failed: item.isError === true,
                }
              : {}),
          },
        },
      ];
    });
  }
  const answers = event === "turn-end" || event === "helper-finish";
  return items.flatMap((item) => {
    const text =
      answers && item.kind === "assistant"
        ? item.blocks
            .flatMap((block) =>
              block.type === "text" ? [block.text.text] : [],
            )
            .join("\n")
        : !answers && item.kind === "user"
          ? item.text.text
          : "";
    return text.trim() === ""
      ? []
      : [{ id: item.id, label: text, input: { text } }];
  });
}

function argumentsOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}
