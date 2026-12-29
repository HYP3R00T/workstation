// One studio's Core part: built, run in a process of its own (process.ts), swapped for a new build when that works,
// started again after a crash, and stopped. Its calls come one after another; the loader (host.ts) sees to that.

import { mkdir, rm } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import type { Project, StudioJobInfo } from "@workstation/protocol";
import type { StudioManifest, StudioUse } from "@workstation/studio-api";
import type { Logger } from "../../../base/logging/logger.ts";
import { messageOf } from "../../../base/shared/errors.ts";
import { inBackground } from "../../../base/shared/in-background.ts";
import type { ConversationHost } from "../../../conversation/host.ts";
import type { Media } from "../../../models/media/media.ts";
import { closed } from "../../../safety/fence/fence.ts";
import { limitNetwork } from "../../../safety/fence/network.ts";
import { room } from "../../../safety/fence/room.ts";
import { onRefused } from "../../../safety/fence/sandbox.ts";
import { built } from "../build/builds.ts";
import {
  asksOf,
  buildsOf,
  environmentFor,
  sandboxFor,
} from "../exchange/asks.ts";
import { groupId, toolGroup } from "../exchange/tool-group.ts";
import type { Problems } from "../problems.ts";
import type { SettingValue } from "../settings.ts";
import { studioConversations, studioProject } from "./conversations.ts";
import { studioEngines } from "./engines.ts";
import { studioModels } from "./models.ts";
import { StudioProcess } from "./process.ts";
import { Rest, type RestTimes, Rhythms } from "./rest.ts";
import type {
  EngineInfo,
  StudioSide,
  StudioToolInfo,
  ToolAnswer,
} from "./wire.ts";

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
  rest?: RestTimes | undefined;
};

export class CorePart {
  readonly #options: CorePartOptions;
  #process: StudioProcess | undefined;
  /** It runs as far as anyone can tell, and its process ended because nothing needed it (rest.ts). */
  #asleep = false;
  #waking: Promise<void> | undefined;
  readonly #rest: Rest;
  readonly #rhythms: Rhythms;
  /** What its code last knew its settings to be. */
  #settings: Record<string, SettingValue> = {};
  #registered = "";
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
    this.#rest = new Rest(() => this.#sleepSoon(), options.rest);
    this.#rhythms = new Rhythms((name) => this.#rhythm(name), options.rest);
  }

  get running(): boolean {
    return this.#process !== undefined || this.#asleep;
  }

  /** It has no process, for want of anything to do. */
  get resting(): boolean {
    return this.#asleep;
  }

  /** Its process, started again when it ended for want of anything to do. */
  async #awake(needed = true): Promise<StudioProcess> {
    if (this.#process === undefined && this.#asleep) {
      this.#waking ??= this.#options
        .turn(() => this.#wake())
        .finally(() => {
          this.#waking = undefined;
        });
      await this.#waking;
    }
    if (needed) this.#rest.need();
    if (this.#process === undefined)
      throw new Error(this.error ?? "It is not running.");
    return this.#process;
  }

  /** Someone has it open. */
  async open(): Promise<void> {
    if (!this.running) return;
    this.#rest.show();
    await this.#awake();
  }

  /** Memory is short: its process ends now if nobody uses it. */
  tidy(): void {
    if (this.#process !== undefined && this.#rest.due(0, true))
      this.#sleepSoon(true);
  }

  #sleepSoon(short = false): void {
    const { id, log } = this.#options;
    inBackground(this.#sleep(short), log, `let studio ${id} rest`);
  }

  async #wake(): Promise<void> {
    if (!this.#asleep || this.#closed || this.#file === undefined) return;
    try {
      // With the settings it knew, so that it is told what changed since.
      await this.#activate(await this.#prepare(this.#file, this.#settings));
      this.settingsChanged();
      this.#options.changed();
    } catch (error) {
      this.#asleep = false;
      if (!this.#closed) this.#crash(error as Error);
    }
  }

  /** Ends its process when nothing needs it. */
  async #sleep(short = false): Promise<void> {
    await this.#options.turn(async () => {
      const process = this.#process;
      if (process === undefined || this.#closed) return;
      const { idle, changedAt } = await process
        .rest()
        .catch(() => ({ idle: false, changedAt: 0 }));
      if (process !== this.#process) return;
      if (!idle || !this.#rest.due(changedAt, short)) return this.#rest.later();
      this.#asleep = true;
      this.#process = undefined;
      await process.stop();
      await limitNetwork(this.#options.scratch, undefined);
      this.#options.changed();
    });
  }

  async #rhythm(name: string): Promise<void> {
    if (!this.running) return;
    try {
      const process = await this.#awake(false);
      await this.#rest.during(() => process.rhythm(name));
    } catch (error) {
      this.#options.problems.add("run", `Its ${name}`, error);
    }
  }

  /** It crashed, and starts again on its own or not until it changes. */
  get crashed(): boolean {
    return this.#crashes > 0;
  }

  get tools(): readonly StudioToolInfo[] {
    return this.running ? this.#tools : [];
  }

  get jobs(): readonly StudioJobInfo[] {
    return this.running ? this.#jobs : [];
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
    const process = await this.#awake();
    try {
      return await process.tool(call, signal);
    } catch (error) {
      this.#options.problems.add("run", `Tool ${call.name}`, error);
      throw error;
    }
  }

  /** Answers another studio. */
  async offer(call: Parameters<StudioSide["offer"]>[0]): Promise<unknown> {
    return (await this.#awake()).offer(call);
  }

  /** The data of a studio it uses changed. */
  otherChanged(studio: string): void {
    const { uses } = this.#options.studio().manifest;
    if (this.running && uses?.some((use) => use.studio === studio))
      this.#tell((process) => process.otherChanged(studio));
  }

  /** Tells it something that it must not miss, also when it sleeps. */
  #tell(what: (process: StudioProcess) => void): void {
    if (this.#process !== undefined) what(this.#process);
    else
      this.#awake(false).then(what, (error: unknown) =>
        this.#options.log.warn(`studio ${this.#options.id} did not wake`, {
          error,
        }),
      );
  }

  async undo(which: Parameters<StudioSide["undo"]>[0]) {
    return (await this.#awake()).undo(which);
  }

  /** Calls one of its routes; undefined when it has none by that method and path. */
  async route(
    request: Parameters<StudioSide["route"]>[0],
  ): Promise<{ status: number; body: unknown } | undefined> {
    if (!this.running)
      return {
        status: 503,
        body: { error: this.error ?? "The studio is not running." },
      };
    return (await this.#awake()).route(request);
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
      ({ file } = await built({
        what: "core",
        folder,
        input: manifest.core,
        into: buildsOf(scratch),
      }));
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
    const now = this.#options.settings();
    if (!this.running || isDeepStrictEqual(now, this.#settings)) return;
    this.#tell((process) => {
      this.#settings = this.#options.settings();
      process.setSettings(this.#settings);
    });
  }

  /** Ends one that is still loading or starting, so that a stop need not wait for it. */
  hurry(): void {
    this.#starting?.kill("It was stopped while it started.");
  }

  async stop(): Promise<void> {
    await this.#end();
    this.#rhythms.set([]);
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
    this.#rhythms.set([]);
    this.hurry();
  }

  #project(): Project {
    const { conversations, id } = this.#options;
    const project = studioProject(conversations, id);
    if (project === undefined) throw new Error("Its project is gone.");
    return project;
  }

  /** A process with the studio's code loaded and not started. */
  async #prepare(
    file: string,
    settings = this.#options.settings(),
  ): Promise<StudioProcess> {
    const { id, conversations, log, dataFolder, scratch, event } =
      this.#options;
    const { folder, manifest } = this.#options.studio();
    const project = this.#project();
    await mkdir(dataFolder, { recursive: true });
    const asks = asksOf(manifest, this.#options.settings());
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
    const own = studioConversations(conversations, manifest, dataFolder, log);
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
        admits: (since) => room.admits(since, project.id),
        jobs: ({ list, ended }) => {
          this.#jobs = list;
          if (ended !== undefined) this.#options.jobEnded(ended);
          this.#options.changed();
        },
        log: ({ message, detail }) =>
          log.info(`studio ${id}: ${message}`, detail),
        open: async ({ key, title }) => {
          named();
          return own.open(key, title);
        },
        send: async ({ key, text, ...options }) => {
          named();
          return own.send(key, text, options);
        },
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
      log,
      print: (line) => log.info(`studio ${id}: ${line}`),
      stuckMs: this.#options.stuckMs,
    });
    this.#starting = fresh;
    this.#settings = settings;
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
    try {
      const { tools, engines, rhythms } = await fresh.activate();
      this.#rhythms.set(rhythms);
      const registered = JSON.stringify([tools, engines]);
      // Waking up changes nothing for whoever uses it.
      if (registered !== this.#registered) this.#register(tools, engines);
      this.#registered = registered;
    } catch (error) {
      fresh.kill();
      throw error;
    } finally {
      this.#starting = undefined;
    }
    this.#process = fresh;
    this.#asleep = false;
    this.#rest.begin();
    this.#follow(fresh);
  }

  /** Puts its tools and engines where agents and the app find them. */
  #register(tools: readonly StudioToolInfo[], engines: readonly EngineInfo[]) {
    const { id, conversations } = this.#options;
    this.#dropTools();
    this.#tools = tools;
    this.#options.media.bring(
      id,
      studioEngines(
        this.#options.studio().manifest,
        engines,
        async (call, signal) => (await this.#awake()).engine(call, signal),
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
  }

  /** Tells it of its project's folders for as long as it runs, and sees to it when it ends. */
  #follow(fresh: StudioProcess): void {
    const { id, conversations } = this.#options;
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
        inBackground(
          this.#options.turn(() => this.load()),
          this.#options.log,
          `load studio ${id} with its other folders`,
        );
      folders = now.join("\n");
    });
    inBackground(
      fresh.ended.then((error) => {
        unfollow();
        if (this.#process !== fresh) return;
        this.#process = undefined;
        if (Date.now() - fresh.startedAt > STEADY_MS) this.#crashes = 0;
        this.#crash(error);
      }),
      this.#options.log,
      `see to the end of studio ${id}`,
    );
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
      this.#retry = setTimeout(
        () =>
          inBackground(
            turn(() => this.#again()),
            log,
            `start studio ${id} again`,
          ),
        pause,
      );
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
    this.#rest.end();
    this.#asleep = false;
    const process = this.#process;
    this.#process = undefined;
    await process?.stop();
  }

  #dropTools(): void {
    this.#registered = "";
    const { conversations, id } = this.#options;
    conversations.tools.removeToolGroup(groupId(id));
    this.#options.media.bring(id, []);
  }
}
