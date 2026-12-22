// The studio loader: finds studios in Core's studio folder and the owner's extra folders, runs the Core part of each one
// switched on in a process of its own, builds its screens for the app, and reloads both when its files change. A studio
// is not sandboxed: it runs as the owner. Its process keeps a crash or an endless loop from reaching Core and the other
// studios; one that crashes is started again a few times. The design note is docs/designs/studios.md.

import { type FSWatcher, watch } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type {
  Project,
  StudioInfo,
  StudioList,
  StudioProblem,
  StudioStreamEvent,
} from "@workstation/protocol";
import type { StudioManifest, StudioRequest } from "@workstation/studio-api";
import type { ConversationHost } from "../conversation/host.ts";
import type { Logger } from "../logging/logger.ts";
import type { SecretStore } from "../secrets/store.ts";
import { messageOf, RequestError } from "../shared/errors.ts";
import { given } from "../shared/given.ts";
import { type Bringing, bring, partsOf } from "./brings.ts";
import { buildWeb } from "./build.ts";
import { StudioConfig } from "./config.ts";
import { studioProject } from "./conversations.ts";
import { CorePart } from "./core-part.ts";
import { copyTemplate, studioId } from "./create.ts";
import {
  apiMisfit,
  type FoundStudio,
  findStudios,
  readStudio,
} from "./manifest.ts";
import { offer, offeredIn } from "./offer.ts";
import { Problems } from "./problems.ts";
import { type SettingValue, StudioSettings } from "./settings.ts";
import { studioStyles, webFolder } from "./styles.ts";

/** Changes to these are never a studio's code. */
const IGNORED = /(^|[/\\])(node_modules|\.git|dist|\.build)([/\\]|$)/;

const SETTLE_MS = 250;

/** How often Core looks for studio folders that came, changed or went. */
const LOOK_MS = 2_000;

class StudioError extends RequestError {}

/** How long Core's own start waits for the studios. */
const OPEN_MS = 5_000;

type Entry = {
  manifest: StudioManifest;
  /** The programs it needs that are not installed. */
  missing: readonly string[];
  folder: string;
  core: CorePart;
  web?: { code: string; css: string; version: number };
  webError?: string;
  problems: Problems;
  listeners: Set<(event: StudioStreamEvent) => void>;
  watcher?: FSWatcher;
  timer?: NodeJS.Timeout;
  changed: Set<string>;
  builds: number;
  /** What is done to it, one after another: never two starts or stops at once. */
  queue: Promise<void>;
};

export type StudioTiming = {
  /** Notice new and removed studio folders, and reload on change. On by default; tests turn it off and call `reload`. */
  watch?: boolean;
  pauses?: readonly number[];
  stuckMs?: number;
};

type StudioHostOptions = StudioTiming & {
  /** The owner's studio folder, always looked in: new studios are made here. */
  home: string;
  /** Where studios were kept before, in the machine folder. Still looked in. */
  older?: string;
  /** Where each studio's data folder goes. */
  data: string;
  /** Which are switched on, and the extra folders. */
  config: string;
  conversations: ConversationHost;
  secrets: SecretStore;
  log: Logger;
} & Bringing;

export class StudioHost {
  readonly #options: StudioHostOptions;
  readonly #config: StudioConfig;
  readonly #settings: StudioSettings;
  readonly #entries = new Map<string, Entry>();
  #closed = false;
  /** What the last look found. */
  #found: readonly FoundStudio[] = [];
  /** Scans one after another, never two at once. */
  #scans: Promise<void> = Promise.resolve();
  #looking: NodeJS.Timeout | undefined;
  readonly #listListeners = new Set<(list: StudioList) => void>();

  private constructor(options: StudioHostOptions, config: StudioConfig) {
    this.#options = options;
    this.#config = config;
    this.#settings = new StudioSettings(config, options.secrets);
  }

  static async open(options: StudioHostOptions): Promise<StudioHost> {
    const host = new StudioHost(
      options,
      await StudioConfig.open(options.config),
    );
    await mkdir(options.home, { recursive: true });
    // One that is slow to start does not hold up Core.
    await Promise.race([host.scan(), delay(OPEN_MS)]);
    if (options.watch !== false) host.#lookLater();
    return host;
  }

  /** Looks for studio folders now and then: a look reads a few small files, and works where watching a folder does not. */
  #lookLater(): void {
    if (this.#closed) return;
    this.#looking = setTimeout(async () => {
      const found = await findStudios(this.#parents());
      if (
        JSON.stringify(found) !== JSON.stringify(this.#found) &&
        !this.#closed
      )
        await this.scan().catch((error: unknown) =>
          this.#options.log.warn("could not take the studios", { error }),
        );
      this.#lookLater();
    }, LOOK_MS);
    this.#looking.unref();
  }

  #parents(): string[] {
    const { home, older } = this.#options;
    return [
      home,
      ...(older === undefined ? [] : [older]),
      ...this.#config.folders,
    ];
  }

  /** Finds the studios in every folder, starts those switched on, and stops those gone or switched off. */
  scan(): Promise<void> {
    const scan = this.#scans.then(async () => {
      this.#found = await findStudios(this.#parents());
      await this.#take(this.#found);
      await this.#bring();
    });
    this.#scans = scan.catch(() => {});
    return scan;
  }

  async #take(found: readonly FoundStudio[]): Promise<void> {
    for (const [id, entry] of this.#entries) {
      // A studio.json that an edit broke keeps the studio as it was.
      const now = found.find((item) => item.folder === entry.folder);
      if (now === undefined || (now.manifest && now.manifest.id !== id)) {
        await this.#stop(entry);
        this.#entries.delete(id);
      }
    }
    const starts: Promise<void>[] = [];
    for (const { manifest, missing = [], folder } of found) {
      if (manifest === undefined) continue;
      const { id } = manifest;
      let entry = this.#entries.get(id);
      if (entry === undefined) {
        entry = this.#makeEntry(manifest, folder);
        this.#entries.set(id, entry);
      }
      entry.manifest = manifest;
      entry.missing = missing;
      // Studios start side by side: a slow one holds up no other.
      if (this.#config.isOn(id)) starts.push(this.#start(entry));
    }
    await Promise.all(starts);
  }

  /** Why the studio.json in a folder cannot be read, if it cannot. */
  #unreadable(folder: string): string | undefined {
    return this.#found.find((item) => item.folder === folder)?.error;
  }

  list(): StudioList {
    const entries = [...this.#entries.values()];
    return {
      studios: entries.map((entry) => this.#info(entry)),
      folders: this.#config.folders,
      home: this.#options.home,
      unreadable: this.#found.flatMap(({ folder, error }) =>
        error === undefined || entries.some((item) => item.folder === folder)
          ? []
          : [{ folder, error }],
      ),
    };
  }

  /** Sends the list now, and again whenever a studio comes, goes or is switched. */
  subscribe(listener: (list: StudioList) => void): () => void {
    this.#listListeners.add(listener);
    listener(this.list());
    return () => this.#listListeners.delete(listener);
  }

  #tellList(): void {
    const list = this.list();
    for (const listener of this.#listListeners) listener(list);
  }

  get(id: string): StudioInfo {
    return this.#info(this.#entry(id));
  }

  async setEnabled(id: string, enabled: boolean): Promise<StudioInfo> {
    const entry = this.#entry(id);
    await this.#config.setOn(id, enabled);
    if (enabled) await this.#start(entry);
    else await this.#stop(entry);
    await this.#bring();
    return this.#info(entry);
  }

  /** Sets a studio's settings; null goes back to the default, or takes a secret away. */
  async set(
    id: string,
    change: Record<string, SettingValue | null>,
  ): Promise<StudioInfo> {
    const entry = this.#entry(id);
    await this.#settings.set(entry.manifest, change);
    entry.core.settingsChanged();
    this.#tellList();
    return this.#info(entry);
  }

  /** Its tools, and where else than in its own project they are on. */
  offeredIn(id: string) {
    return offeredIn(this.#options.conversations, id);
  }

  /** Switches its tools on or off in another project, or everywhere. */
  offer(id: string, to: string, on: boolean): Promise<void> {
    return offer(
      this.#options.conversations,
      this.#entry(id).manifest.id,
      to,
      on,
    );
  }

  /** Puts what the studios that are on bring in its places (brings.ts), and tells the list. */
  async #bring(): Promise<void> {
    if (this.#closed) return;
    const workspace = this.#options.conversations.workspace();
    await bring(
      this.#options,
      [...this.#entries.values()].filter(
        ({ manifest }) =>
          this.#config.isOn(manifest.id) && apiMisfit(manifest) === undefined,
      ),
      (id) => {
        const project = this.#project(id);
        return project === undefined
          ? undefined
          : workspace.sections.find((item) => item.projectId === project.id)
              ?.id;
      },
      (id, what, error) =>
        this.#entries.get(id)?.problems.add("start", what, error),
    );
    this.#tellList();
  }

  /** Makes a studio from the template in the owner's studio folder, and switches it on. */
  async create(input: {
    name: string;
    description?: string;
    conversationId: number;
  }): Promise<StudioInfo> {
    const id = studioId(input.name);
    const folder = join(this.#options.home, id);
    if (
      this.#entries.has(id) ||
      (await stat(folder).catch(() => undefined)) !== undefined
    )
      throw new StudioError(409, `There is already a studio ${id}.`);
    await copyTemplate(folder, {
      id,
      name: input.name,
      description: input.description ?? "",
    });
    await this.#config.setMadeIn(id, input.conversationId);
    await this.scan();
    return this.setEnabled(id, true);
  }

  /** The conversation an agent made the studio in, if one did. */
  madeIn(id: string): number | undefined {
    return this.#config.madeIn(id);
  }

  async setFolders(folders: string[]): Promise<StudioList> {
    await this.#config.setFolders(folders);
    await this.scan();
    return this.list();
  }

  /** A studio's newest errors, newest first. */
  problems(id: string): readonly StudioProblem[] {
    return this.#entry(id).problems.list;
  }

  /** The bundle of a studio's screens, for the app to load. */
  webCode(id: string): string {
    const entry = this.#entry(id);
    if (entry.web === undefined)
      throw new StudioError(
        404,
        entry.webError ?? `${entry.manifest.name} has no screens built.`,
      );
    return entry.web.code;
  }

  /** The styles of a studio's screens: the Tailwind classes they use, and their own CSS. */
  webStyles(id: string): string {
    return this.#entry(id).web?.css ?? "";
  }

  /** Calls one of a running studio's routes. */
  async call(
    id: string,
    request: StudioRequest,
  ): Promise<{ status: number; body: unknown }> {
    const entry = this.#entry(id);
    if (!this.#config.isOn(id))
      throw new StudioError(404, `${entry.manifest.name} is switched off.`);
    try {
      const answer = await entry.core.route(request);
      if (answer !== undefined) return answer;
    } catch (error) {
      this.#options.log.warn(`studio ${id} route ${request.path} failed`, {
        error,
      });
      entry.problems.add(
        "run",
        `Route ${request.method} ${request.path}`,
        error,
      );
      return { status: 500, body: { error: messageOf(error) } };
    }
    throw new StudioError(
      404,
      `${entry.manifest.name} has no route ${request.method} ${request.path}.`,
    );
  }

  /** Follows a studio: its info when it changes (a rebuild, a reload, an error) and the events its Core part emits. */
  follow(id: string, listener: (event: StudioStreamEvent) => void): () => void {
    const entry = this.#entry(id);
    entry.listeners.add(listener);
    return () => entry.listeners.delete(listener);
  }

  /** Reloads a studio now, as a change to its files would: for tests, and the studios page's reload button. */
  async reload(id: string): Promise<StudioInfo> {
    const entry = this.#entry(id);
    if (this.#config.isOn(id)) {
      entry.changed.add("studio.json");
      await this.#flush(entry);
      await this.#bring();
    }
    return this.#info(entry);
  }

  async close(): Promise<void> {
    this.#closed = true;
    for (const { core } of this.#entries.values()) core.close();
    clearTimeout(this.#looking);
    await Promise.all([...this.#entries.values()].map((it) => this.#stop(it)));
    await this.#scans;
  }

  #entry(id: string): Entry {
    const entry = this.#entries.get(id);
    if (entry === undefined)
      throw new StudioError(404, `There is no studio ${id}.`);
    return entry;
  }

  #info(entry: Entry): StudioInfo {
    const { manifest } = entry;
    const project = this.#project(manifest.id);
    const enabled = this.#config.isOn(manifest.id);
    const error =
      this.#unreadable(entry.folder) ??
      (enabled ? apiMisfit(manifest) : undefined) ??
      entry.core.error ??
      entry.webError;
    return {
      id: manifest.id,
      name: manifest.name,
      description: manifest.description ?? "",
      ...given({ card: manifest.card }),
      version: manifest.version ?? "0.0.0",
      folder: entry.folder,
      enabled,
      ...(project === undefined ? {} : { projectId: project.id }),
      hasWeb: manifest.web !== undefined,
      parts: partsOf(manifest),
      ...given({
        settings:
          manifest.settings === undefined
            ? undefined
            : this.#settings.shown(manifest),
        commands: manifest.commands,
      }),
      ...(entry.web === undefined ? {} : { webVersion: entry.web.version }),
      ...(error === undefined ? {} : { error }),
      running: entry.core.running,
      ...(entry.missing.length === 0 ? {} : { missing: [...entry.missing] }),
    };
  }

  #project(id: string): Project | undefined {
    return studioProject(this.#options.conversations, id);
  }

  #publish(entry: Entry, event: StudioStreamEvent): void {
    for (const listener of entry.listeners) {
      try {
        listener(event);
      } catch {}
    }
  }

  /** Runs `work` on a studio after what is already being done to it. */
  #turn(entry: Entry, work: () => Promise<void>): Promise<void> {
    const turn = entry.queue.then(work);
    entry.queue = turn.catch((error: unknown) =>
      this.#options.log.error(`studio ${entry.manifest.id} failed`, { error }),
    );
    return turn;
  }

  /** Starts a studio switched on: its project, its Core part, its screens, and the watch on its folder. */
  #start(entry: Entry): Promise<void> {
    return this.#turn(entry, async () => {
      // One that crashed starts again on its own, or not until it changes.
      if (this.#closed || entry.core.crashed) return;
      const { manifest } = entry;
      // One with no code of its own, only skills or hooks, needs no place to work in.
      if (
        (manifest.core ?? manifest.web) !== undefined &&
        this.#project(manifest.id) === undefined
      )
        await this.#options.conversations.projects.createProject(
          { name: manifest.name, folders: [entry.folder], icon: "layers" },
          manifest.id,
        );
      if (!entry.core.running && manifest.core !== undefined)
        entry.changed.add(manifest.core);
      if (entry.web === undefined && manifest.web !== undefined)
        entry.changed.add(manifest.web);
      await this.#apply(entry);
      this.#watch(entry);
    });
  }

  #makeEntry(manifest: StudioManifest, folder: string): Entry {
    const { data, conversations, log, pauses, stuckMs } = this.#options;
    const problems = new Problems();
    const entry: Entry = {
      manifest,
      missing: [],
      folder,
      core: new CorePart({
        id: manifest.id,
        studio: () => entry,
        dataFolder: join(data, manifest.id),
        conversations,
        settings: () => this.#settings.values(entry.manifest),
        log,
        problems,
        event: (type, value) =>
          this.#publish(entry, { kind: "event", type, data: value }),
        changed: () =>
          this.#publish(entry, { kind: "info", studio: this.#info(entry) }),
        turn: (work) => this.#turn(entry, work),
        pauses,
        stuckMs,
      }),
      listeners: new Set(),
      changed: new Set(),
      builds: 0,
      problems,
      queue: Promise.resolve(),
    };
    return entry;
  }

  #watch(entry: Entry): void {
    if (entry.watcher !== undefined || this.#options.watch === false) return;
    try {
      entry.watcher = watch(
        entry.folder,
        { recursive: true },
        (_event, name) => {
          if (name === null || IGNORED.test(name)) return;
          entry.changed.add(name);
          clearTimeout(entry.timer);
          entry.timer = setTimeout(() => void this.#flush(entry), SETTLE_MS);
        },
      );
      entry.watcher.on("error", () => {});
    } catch (error) {
      this.#options.log.warn(`cannot watch studio ${entry.manifest.id}`, {
        error,
      });
    }
  }

  #stop(entry: Entry): Promise<void> {
    clearTimeout(entry.timer);
    entry.watcher?.close();
    delete entry.watcher;
    entry.core.hurry();
    return this.#turn(entry, async () => {
      await entry.core.stop();
      entry.changed.clear();
      delete entry.web;
      delete entry.webError;
      this.#publish(entry, { kind: "info", studio: this.#info(entry) });
    });
  }

  /** Applies the changes collected since the last flush. */
  #flush(entry: Entry): Promise<void> {
    return this.#turn(entry, () => this.#apply(entry)).catch(() => {});
  }

  /** Takes a new manifest, Core part or screens, in that order. */
  async #apply(entry: Entry): Promise<void> {
    const changed = [...entry.changed];
    entry.changed.clear();
    if (changed.length === 0 || this.#closed) return;
    if (changed.includes("studio.json")) {
      const now = await readStudio(entry.folder);
      if (now?.manifest && now.manifest.id === entry.manifest.id) {
        entry.manifest = now.manifest;
        entry.missing = now.missing;
      }
    }
    const { manifest } = entry;
    const misfit = apiMisfit(manifest);
    if (misfit !== undefined) {
      entry.problems.add("start", "It cannot run", misfit);
      this.#publish(entry, { kind: "info", studio: this.#info(entry) });
      return;
    }
    const inWeb = (name: string) =>
      manifest.web !== undefined &&
      name.split(/[/\\]/)[0] === manifest.web.split("/")[0];
    if (manifest.core !== undefined && changed.some((name) => !inWeb(name)))
      await entry.core.load();
    if (
      manifest.web !== undefined &&
      (entry.web === undefined ||
        changed.some(inWeb) ||
        changed.includes("studio.json"))
    )
      await this.#loadWeb(entry);
    this.#publish(entry, { kind: "info", studio: this.#info(entry) });
  }

  /** Bundles the screens; a build that fails keeps the last good bundle and says why. */
  async #loadWeb(entry: Entry): Promise<void> {
    const { manifest } = entry;
    if (manifest.web === undefined) return;
    try {
      const code = await buildWeb(manifest.id, entry.folder, manifest.web);
      const css = await studioStyles(webFolder(entry.folder, manifest.web));
      entry.builds += 1;
      entry.web = { code, css, version: entry.builds };
      delete entry.webError;
    } catch (error) {
      entry.webError = `Its screens did not build: ${messageOf(error)}`;
      entry.problems.add("build", "Its screens did not build", error);
      this.#options.log.warn(`studio ${manifest.id} screens did not build`, {
        error,
      });
    }
  }
}
