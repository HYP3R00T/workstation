// The studio loader: finds studios in Core's studio folder and the owner's extra folders, runs the Core part of each
// one switched on, builds its screens for the app, and reloads both when its files change. A studio is not sandboxed:
// its code runs inside Core as the owner. What it registers through its context is tracked so a stop or a reload takes
// all of it back. The design note is docs/designs/studios.md.

import { type FSWatcher, watch } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  Project,
  StudioInfo,
  StudioList,
  StudioStreamEvent,
} from "@workstation/protocol";
import type {
  RouteHandler,
  StudioContext,
  StudioManifest,
  StudioRequest,
  StudioTool,
} from "@workstation/studio-api";
import type { ConversationHost } from "../conversation/host.ts";
import type { Logger } from "../logging/logger.ts";
import { RequestError } from "../shared/errors.ts";
import { writePrivateFile } from "../storage/home.ts";
import { buildCore, buildWeb } from "./build.ts";
import { StudioConfig } from "./config.ts";
import { studioConversations, studioProject } from "./conversations.ts";
import { answerOf, dataPath, messageOf } from "./helpers.ts";
import { type FoundStudio, findStudios, readStudio } from "./manifest.ts";
import { studioStyles, webFolder } from "./styles.ts";
import { groupId, toolGroup } from "./tool-group.ts";

/** Changes to these are never a studio's code. */
const IGNORED = /(^|[/\\])(node_modules|\.git|dist|\.build)([/\\]|$)/;

const SETTLE_MS = 250;

/** How often Core looks for studio folders that came, changed or went. */
const LOOK_MS = 2_000;

class StudioError extends RequestError {}

type Running = {
  tools: StudioTool<Record<string, unknown>>[];
  routes: Map<string, RouteHandler>;
  stops: (() => void | Promise<void>)[];
  /** The module's activate, to start it again if its replacement fails. */
  activate: (ctx: StudioContext) => unknown;
};

type Entry = {
  manifest: StudioManifest;
  folder: string;
  running?: Running;
  error?: string;
  web?: { code: string; css: string; version: number };
  webError?: string;
  listeners: Set<(event: StudioStreamEvent) => void>;
  watcher?: FSWatcher;
  timer?: NodeJS.Timeout;
  changed: Set<string>;
  builds: number;
  /** Reloads one after another, never two at once. */
  queue: Promise<void>;
};

type StudioHostOptions = {
  /** Core's own studio folder, always looked in. */
  home: string;
  /** Where each studio's data folder goes. */
  data: string;
  /** Which are switched on, and the extra folders. */
  config: string;
  conversations: ConversationHost;
  log: Logger;
  /** Notice new and removed studio folders, and reload on change. On by default; tests turn it off and call `reload`. */
  watch?: boolean;
};

export class StudioHost {
  readonly #options: StudioHostOptions;
  readonly #config: StudioConfig;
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
  }

  static async open(options: StudioHostOptions): Promise<StudioHost> {
    const host = new StudioHost(
      options,
      await StudioConfig.open(options.config),
    );
    await mkdir(options.home, { recursive: true });
    await host.scan();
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
    return [this.#options.home, ...this.#config.folders];
  }

  /** Finds the studios in every folder, starts those switched on, and stops those gone or switched off. */
  scan(): Promise<void> {
    const scan = this.#scans.then(async () => {
      this.#found = await findStudios(this.#parents());
      await this.#take(this.#found);
      this.#tellList();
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
    for (const { manifest, folder } of found) {
      if (manifest === undefined) continue;
      const { id } = manifest;
      let entry = this.#entries.get(id);
      if (entry === undefined) {
        entry = {
          manifest,
          folder,
          listeners: new Set(),
          changed: new Set(),
          builds: 0,
          queue: Promise.resolve(),
        };
        this.#entries.set(id, entry);
      } else entry.manifest = manifest;
      if (this.#config.isOn(id)) await this.#start(entry);
      else await this.#stop(entry);
    }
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
    this.#tellList();
    return this.#info(entry);
  }

  async setFolders(folders: string[]): Promise<StudioList> {
    await this.#config.setFolders(folders);
    await this.scan();
    return this.list();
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
    const handler = entry.running?.routes.get(
      `${request.method} ${request.path}`,
    );
    if (handler === undefined)
      throw new StudioError(
        404,
        `${entry.manifest.name} has no route ${request.method} ${request.path}.`,
      );
    try {
      return answerOf(await handler(request));
    } catch (error) {
      this.#options.log.warn(`studio ${id} route ${request.path} failed`, {
        error,
      });
      return { status: 500, body: { error: messageOf(error) } };
    }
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
    }
    return this.#info(entry);
  }

  async close(): Promise<void> {
    this.#closed = true;
    clearTimeout(this.#looking);
    await this.#scans;
    for (const entry of this.#entries.values()) await this.#stop(entry);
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
    const error =
      this.#unreadable(entry.folder) ?? entry.error ?? entry.webError;
    return {
      id: manifest.id,
      name: manifest.name,
      description: manifest.description ?? "",
      version: manifest.version ?? "0.0.0",
      folder: entry.folder,
      enabled: this.#config.isOn(manifest.id),
      ...(project === undefined ? {} : { projectId: project.id }),
      hasWeb: manifest.web !== undefined,
      ...(entry.web === undefined ? {} : { webVersion: entry.web.version }),
      ...(error === undefined ? {} : { error }),
      running: entry.running !== undefined,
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

  /** Starts a studio switched on: its project, its Core part, its screens, and the watch on its folder. */
  async #start(entry: Entry): Promise<void> {
    if (this.#closed) return;
    const { manifest } = entry;
    if (this.#project(manifest.id) === undefined)
      await this.#options.conversations.projects.createProject(
        { name: manifest.name, folders: [entry.folder], icon: "layers" },
        manifest.id,
      );
    if (entry.running === undefined && manifest.core !== undefined) {
      entry.changed.add(manifest.core);
      await this.#flush(entry);
    } else if (entry.web === undefined && manifest.web !== undefined) {
      entry.changed.add(manifest.web);
      await this.#flush(entry);
    }
    if (entry.watcher === undefined && this.#options.watch !== false) {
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
        this.#options.log.warn(`cannot watch studio ${manifest.id}`, { error });
      }
    }
  }

  async #stop(entry: Entry): Promise<void> {
    clearTimeout(entry.timer);
    entry.watcher?.close();
    delete entry.watcher;
    await entry.queue;
    if (entry.running !== undefined)
      await this.#deactivate(entry, entry.running);
    delete entry.running;
    delete entry.error;
    delete entry.web;
    delete entry.webError;
    this.#publish(entry, { kind: "info", studio: this.#info(entry) });
  }

  /** Applies the changes collected since the last flush: a new manifest, Core part or screens, in that order. */
  #flush(entry: Entry): Promise<void> {
    entry.queue = entry.queue.then(async () => {
      const changed = [...entry.changed];
      entry.changed.clear();
      if (changed.length === 0 || this.#closed) return;
      if (changed.includes("studio.json")) {
        const manifest = (await readStudio(entry.folder))?.manifest;
        if (manifest?.id === entry.manifest.id) entry.manifest = manifest;
      }
      const { manifest } = entry;
      const inWeb = (name: string) =>
        manifest.web !== undefined &&
        name.split(/[/\\]/)[0] === manifest.web.split("/")[0];
      if (manifest.core !== undefined && changed.some((name) => !inWeb(name)))
        await this.#loadCore(entry);
      if (
        manifest.web !== undefined &&
        (entry.web === undefined ||
          changed.some(inWeb) ||
          changed.includes("studio.json"))
      )
        await this.#loadWeb(entry);
      this.#publish(entry, { kind: "info", studio: this.#info(entry) });
    });
    return entry.queue;
  }

  /**
   * Bundles the Core part into one module and runs it in place of the old one. A build or import that fails, or an
   * `activate` that throws, leaves the last good version running.
   */
  async #loadCore(entry: Entry): Promise<void> {
    const { manifest } = entry;
    if (manifest.core === undefined) return;
    const log = this.#options.log;
    let activate: (ctx: StudioContext) => unknown;
    try {
      const file = await buildCore(
        entry.folder,
        manifest.core,
        join(this.#options.data, manifest.id, ".build"),
      );
      const module = (await import(pathToFileURL(file).href)) as {
        default?: unknown;
      };
      if (typeof module.default !== "function")
        throw new Error(
          `${manifest.core} has no default export activate(ctx).`,
        );
      activate = module.default as (ctx: StudioContext) => unknown;
    } catch (error) {
      entry.error = `Its Core part did not load: ${messageOf(error)}`;
      log.warn(`studio ${manifest.id} did not load`, { error });
      return;
    }
    const old = entry.running;
    if (old !== undefined) await this.#deactivate(entry, old);
    const fresh = await this.#activate(entry, activate);
    if (fresh instanceof Error) {
      entry.error = `Its Core part failed to start: ${fresh.message}`;
      log.warn(`studio ${manifest.id} failed to start`, { error: fresh });
      delete entry.running;
      if (old !== undefined) {
        // Back to the version that worked: its activate runs again with a fresh context.
        const again = await this.#activate(entry, old.activate);
        if (!(again instanceof Error)) entry.running = again;
      }
      return;
    }
    entry.running = fresh;
    delete entry.error;
    log.info(`studio ${manifest.id} running`);
  }

  async #activate(
    entry: Entry,
    activate: (ctx: StudioContext) => unknown,
  ): Promise<Running | Error> {
    const { manifest } = entry;
    const project = this.#project(manifest.id);
    if (project === undefined) return new Error("its project is gone");
    const running: Running = {
      tools: [],
      routes: new Map(),
      stops: [],
      activate,
    };
    const dataFolder = join(this.#options.data, manifest.id);
    await mkdir(dataFolder, { recursive: true });
    const route =
      (method: StudioRequest["method"]) =>
      (path: string, handler: RouteHandler) => {
        running.routes.set(
          `${method} ${path.startsWith("/") ? path : `/${path}`}`,
          handler,
        );
      };
    const host = this;
    const ctx: StudioContext = {
      id: manifest.id,
      folder: entry.folder,
      dataFolder,
      // Read when used, so a folder the owner adds to the project counts at once.
      project: {
        id: project.id,
        get folders() {
          return [...(host.#project(manifest.id)?.folders ?? project.folders)];
        },
      },
      tools: {
        register: (tool) => {
          running.tools.push(tool as StudioTool<Record<string, unknown>>);
        },
      },
      routes: {
        get: route("GET"),
        post: route("POST"),
        put: route("PUT"),
        delete: route("DELETE"),
      },
      events: {
        emit: (type, data) =>
          this.#publish(entry, { kind: "event", type, data: data ?? null }),
      },
      conversations: studioConversations(
        this.#options.conversations,
        manifest,
        dataFolder,
      ),
      storage: {
        read: async (name, fallback) => {
          try {
            return JSON.parse(
              await readFile(dataPath(dataFolder, name), "utf8"),
            );
          } catch {
            return fallback;
          }
        },
        write: (name, value) =>
          writePrivateFile(
            dataPath(dataFolder, name),
            `${JSON.stringify(value, null, 2)}\n`,
          ),
      },
      onStop: (stop) => {
        running.stops.push(stop);
      },
      log: (message, detail) =>
        this.#options.log.info(`studio ${manifest.id}: ${message}`, detail),
    };
    try {
      await activate(ctx);
      if (running.tools.length > 0)
        this.#options.conversations.tools.addToolGroup(
          toolGroup(manifest, project.id, running.tools),
        );
      return running;
    } catch (error) {
      await this.#deactivate(entry, running);
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  async #deactivate(entry: Entry, running: Running): Promise<void> {
    this.#options.conversations.tools.removeToolGroup(
      groupId(entry.manifest.id),
    );
    for (const stop of running.stops.reverse()) {
      try {
        await stop();
      } catch (error) {
        this.#options.log.warn(`studio ${entry.manifest.id} stop failed`, {
          error,
        });
      }
    }
    running.stops = [];
    running.routes.clear();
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
      this.#options.log.warn(`studio ${manifest.id} screens did not build`, {
        error,
      });
    }
  }
}
