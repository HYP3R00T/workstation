// One studio's Core part: built, run in a process of its own (process.ts), swapped for a new build when that works,
// started again after a crash, and stopped. Its calls come one after another; the loader (host.ts) sees to that.

import { mkdir, rm } from "node:fs/promises";
import type { Project, StudioJobInfo } from "@workstation/protocol";
import type { StudioManifest, StudioUse } from "@workstation/studio-api";
import type { ConversationHost } from "../conversation/host.ts";
import { closed } from "../fence/fence.ts";
import { limitNetwork } from "../fence/network.ts";
import { onRefused } from "../fence/sandbox.ts";
import type { Logger } from "../logging/logger.ts";
import type { Media } from "../media/media.ts";
import { messageOf } from "../shared/errors.ts";
import { asksOf, buildsOf, environmentFor, sandboxFor } from "./asks.ts";
import { buildCore } from "./build.ts";
import { studioConversations, studioProject } from "./conversations.ts";
import { studioEngines } from "./engines.ts";
import { studioModels } from "./models.ts";
import type { Problems } from "./problems.ts";
import { StudioProcess } from "./process.ts";
import type { SettingValue } from "./settings.ts";
import { groupId, toolGroup } from "./tool-group.ts";
import type { StudioSide, StudioToolInfo, ToolAnswer } from "./wire.ts";

/** How long after a crash a studio starts again, each time longer; after the last it waits for a change or a reload. */
const PAUSES_MS = [1_000, 5_000, 30_000, 120_000];
/** A studio that ran this long before it crashed gets all its tries again. */
const STEADY_MS = 5 * 60_000;

type CorePartOptions = {
  id: string;
  /** Its folder and studio.json, as they are now. */
  studio(): { folder: string; manifest: StudioManifest };
  /** Where its data goes. */
  dataFolder: string;
  /** Its own folder among Core's, for builds, caches and what is temporary. */
  scratch: string;
  conversations: ConversationHost;
  media: Media;
  /** The values of its settings now. */
  settings(): Record<string, SettingValue>;
  log: Logger;
  problems: Problems;
  /** An event for its screens. */
  event(type: string, data: unknown): void;
  /** It crashed, or runs again. */
  changed(): void;
  /** Asks another studio, as far as it may. */
  use(use: StudioUse, args: unknown): Promise<unknown>;
  /** Told when its code runs. */
  started(): void;
  /** One of its jobs is over. */
  jobEnded(job: StudioJobInfo): void;
  /** Puts work after what is already being done to the studio. */
  turn(work: () => Promise<void>): Promise<void>;
  pauses?: readonly number[] | undefined;
  stuckMs?: number | undefined;
};

export class CorePart {
  readonly #options: CorePartOptions;
  #process: StudioProcess | undefined;
  #starting: StudioProcess | undefined;
  /** The build that ran last, to go back to or start again. */
  #file: string | undefined;
  /** Crashes in a row. */
  #crashes = 0;
  #retry: NodeJS.Timeout | undefined;
  #closed = false;
  /** What it registered, for as long as it runs. */
  #tools: readonly StudioToolInfo[] = [];
  /** Its jobs, as it last said. */
  #jobs: readonly StudioJobInfo[] = [];
  /** Why it is not running, or why its last change was not taken. */
  error: string | undefined;

  constructor(options: CorePartOptions) {
    this.#options = options;
  }

  get running(): boolean {
    return this.#process !== undefined;
  }

  /** It crashed, and starts again on its own or not until it changes. */
  get crashed(): boolean {
    return this.#crashes > 0;
  }

  get tools(): readonly StudioToolInfo[] {
    return this.#process === undefined ? [] : this.#tools;
  }

  get jobs(): readonly StudioJobInfo[] {
    return this.#process === undefined ? [] : this.#jobs;
  }

  get pid(): number | undefined {
    return this.#process?.pid;
  }

  async stopJob(id: number): Promise<boolean> {
    return (await this.#process?.stopJob(id)) === true;
  }

  /** Runs one of its tools, for an agent or for the person. */
  async tool(
    call: Parameters<StudioSide["tool"]>[0],
    signal?: AbortSignal,
  ): Promise<ToolAnswer> {
    if (this.#process === undefined)
      throw new Error(this.error ?? "It is not running.");
    try {
      return await this.#process.tool(call, signal);
    } catch (error) {
      this.#options.problems.add("run", `Tool ${call.name}`, error);
      throw error;
    }
  }

  /** Answers another studio. */
  offer(call: Parameters<StudioSide["offer"]>[0]): Promise<unknown> {
    if (this.#process === undefined)
      throw new Error(this.error ?? "It is not running.");
    return this.#process.offer(call);
  }

  otherChanged(studio: string): void {
    this.#process?.otherChanged(studio);
  }

  undo(which: Parameters<StudioSide["undo"]>[0]) {
    if (this.#process === undefined)
      throw new Error(this.error ?? "It is not running.");
    return this.#process.undo(which);
  }

  /** Calls one of its routes; undefined when it has none by that method and path. */
  async route(
    request: Parameters<StudioSide["route"]>[0],
  ): Promise<{ status: number; body: unknown } | undefined> {
    if (this.#process === undefined)
      return {
        status: 503,
        body: { error: this.error ?? "The studio is not running." },
      };
    return this.#process.route(request);
  }

  /**
   * Builds it and runs it in place of the old one. A build or import that fails, or an `activate` that throws, leaves
   * the last good version running.
   */
  async load(): Promise<void> {
    const { id, log, problems, scratch } = this.#options;
    const { folder, manifest } = this.#options.studio();
    if (manifest.core === undefined) return;
    const old = this.#file;
    let file: string | undefined;
    let fresh: StudioProcess;
    try {
      file = await buildCore(folder, manifest.core, buildsOf(scratch));
      fresh = await this.#prepare(file);
    } catch (error) {
      this.error = `Its Core part did not load: ${messageOf(error)}`;
      log.warn(`studio ${id} did not load`, { error });
      problems.add("build", "Its Core part did not load", error);
      if (file !== undefined) await rm(file, { force: true });
      return;
    }
    await this.#end();
    this.#crashes = 0;
    try {
      await this.#activate(fresh);
      this.#file = file;
      this.error = undefined;
      if (old !== undefined) await rm(old, { force: true });
      log.info(`studio ${id} running`);
      this.#options.started();
    } catch (error) {
      this.error = `Its Core part failed to start: ${messageOf(error)}`;
      log.warn(`studio ${id} failed to start`, { error });
      problems.add("start", "Its Core part failed to start", error);
      await rm(file, { force: true });
      // Back to the version that worked, started afresh.
      if (old !== undefined)
        await this.#prepare(old)
          .then((again) => this.#activate(again))
          .catch(() => {});
      if (this.#process === undefined) this.#dropTools();
    }
  }

  /** Tells it that its settings changed. */
  settingsChanged(): void {
    this.#process?.setSettings(this.#options.settings());
  }

  /** Ends one that is still loading or starting, so that a stop need not wait for it. */
  hurry(): void {
    this.#starting?.kill("It was stopped while it started.");
  }

  async stop(): Promise<void> {
    await this.#end();
    this.#dropTools();
    if (this.#file !== undefined) await rm(this.#file, { force: true });
    onRefused.delete(this.#options.scratch);
    await limitNetwork(this.#options.scratch, undefined);
    this.#jobs = [];
    this.#file = undefined;
    this.#crashes = 0;
    this.error = undefined;
  }

  /** Stops it for good. */
  close(): void {
    this.#closed = true;
    this.hurry();
  }

  #project(): Project {
    const { conversations, id } = this.#options;
    const project = studioProject(conversations, id);
    if (project === undefined) throw new Error("Its project is gone.");
    return project;
  }

  /** A process with the studio's code loaded and not started. */
  async #prepare(file: string): Promise<StudioProcess> {
    const { id, conversations, log, dataFolder, scratch, event } =
      this.#options;
    const { folder, manifest } = this.#options.studio();
    const project = this.#project();
    await mkdir(dataFolder, { recursive: true });
    const settings = this.#options.settings();
    const asks = asksOf(manifest, settings);
    const sandbox = await sandboxFor(asks, {
      folder,
      dataFolder,
      scratch,
      projectFolders: project.folders,
    });
    const env = await environmentFor(asks);
    await limitNetwork(scratch, closed(sandbox) ? undefined : sandbox.sites);
    onRefused.set(scratch, (host) =>
      this.#options.problems.add(
        "run",
        `${host} is out of reach`,
        new Error("Name the sites it needs under `network` in studio.json."),
      ),
    );
    if (this.#closed) throw new Error("Core is stopping.");
    const own = studioConversations(conversations, manifest, dataFolder);
    const named = () => {
      if (!asks.agents)
        throw new Error('Add "asksAgents": true to studio.json first.');
    };
    const fresh = new StudioProcess({
      uses: (asks.uses ?? []).map(({ studio }) => studio),
      about: {
        id,
        file,
        folder,
        dataFolder,
        project: { id: project.id, folders: [...project.folders] },
        settings,
      },
      sandbox,
      env,
      core: {
        event: ({ type, data }) => event(type, data),
        jobs: ({ list, ended }) => {
          this.#jobs = list;
          if (ended !== undefined) this.#options.jobEnded(ended);
          this.#options.changed();
        },
        log: ({ message, detail }) =>
          log.info(`studio ${id}: ${message}`, detail),
        open: async ({ key, title }) => (named(), own.open(key, title)),
        send: async ({ key, text, ...options }) => (
          named(), own.send(key, text, options)
        ),
        list: () => own.list(),
        use: async ({ studio, offer, args }) => {
          // By what it asked for when it started, which is what the person agreed to.
          const use = asks.uses?.find(
            (item) => item.studio === studio && item.offer === offer,
          );
          if (use === undefined)
            throw new Error(
              `Name ${offer} of the studio ${studio} under "uses" in studio.json first.`,
            );
          return this.#options.use(use, args);
        },
        ...studioModels(conversations, this.#options.media, manifest.name),
      },
      print: (line) => log.info(`studio ${id}: ${line}`),
      stuckMs: this.#options.stuckMs,
    });
    this.#starting = fresh;
    try {
      await fresh.load();
      return fresh;
    } catch (error) {
      this.#starting = undefined;
      fresh.kill();
      throw error;
    }
  }

  /** Starts a loaded process and makes it the studio's, until it ends. */
  async #activate(fresh: StudioProcess): Promise<void> {
    const { id, conversations } = this.#options;
    try {
      const { tools, engines } = await fresh.activate();
      this.#tools = tools;
      this.#dropTools();
      this.#options.media.bring(
        id,
        studioEngines(
          this.#options.studio().manifest,
          engines,
          (call, signal) => {
            if (this.#process === undefined)
              throw new Error(this.error ?? "It is not running.");
            return this.#process.engine(call, signal);
          },
        ),
      );
      if (tools.length > 0)
        conversations.tools.addToolGroup(
          toolGroup(
            this.#options.studio().manifest,
            this.#project().id,
            tools,
            (call, signal) => this.tool(call, signal),
          ),
        );
    } catch (error) {
      fresh.kill();
      throw error;
    } finally {
      this.#starting = undefined;
    }
    this.#process = fresh;
    let folders: string | undefined;
    const unfollow = conversations.store.subscribeWorkspace(() => {
      const now = studioProject(conversations, id)?.folders ?? [];
      if (folders !== now.join("\n")) fresh.setFolders([...now]);
      // What it may reach is settled when it starts.
      if (
        folders !== undefined &&
        folders !== now.join("\n") &&
        this.#options.studio().manifest.folders?.some((it) => "project" in it)
      )
        void this.#options.turn(() => this.load());
      folders = now.join("\n");
    });
    void fresh.ended.then((error) => {
      unfollow();
      if (this.#process !== fresh) return;
      this.#process = undefined;
      if (Date.now() - fresh.startedAt > STEADY_MS) this.#crashes = 0;
      this.#crash(error);
    });
  }

  /** It ended by itself, or did not start again: another try after a pause, until there have been enough. */
  #crash(error: Error): void {
    const {
      id,
      log,
      problems,
      turn,
      changed,
      pauses = PAUSES_MS,
    } = this.#options;
    const pause = pauses[this.#crashes];
    this.#crashes += 1;
    log.warn(`studio ${id} crashed`, { error });
    problems.add("run", "It crashed", error);
    if (pause === undefined) {
      this.error = `It crashed ${this.#crashes} times and stays off until it changes or is reloaded: ${error.message}`;
      this.#dropTools();
    } else {
      this.error = `It crashed and starts again in ${Math.ceil(pause / 1000)} s: ${error.message}`;
      this.#retry = setTimeout(() => void turn(() => this.#again()), pause);
    }
    changed();
  }

  async #again(): Promise<void> {
    if (this.#closed || this.#process !== undefined) return;
    if (this.#file === undefined || this.#crashes === 0) return;
    try {
      await this.#activate(await this.#prepare(this.#file));
      this.error = undefined;
      this.#options.changed();
    } catch (error) {
      if (!this.#closed) this.#crash(error as Error);
    }
  }

  /** Ends its process, if it runs, and the wait to start it again. */
  async #end(): Promise<void> {
    clearTimeout(this.#retry);
    const process = this.#process;
    this.#process = undefined;
    await process?.stop();
  }

  #dropTools(): void {
    const { conversations, id } = this.#options;
    conversations.tools.removeToolGroup(groupId(id));
    this.#options.media.bring(id, []);
  }
}
