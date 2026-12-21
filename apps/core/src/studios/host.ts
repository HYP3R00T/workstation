// The studio loader: finds studios in Core's studio folder and the owner's extra folders, runs the Core part of each
// one switched on, builds its screens for the app, and reloads both when its files change. A studio is not sandboxed:
// its code runs inside Core as the owner. What it registers through its context is tracked so a stop or a reload takes
// all of it back. The design note is docs/discovery/studio-plugins.md.

import { randomUUID } from "node:crypto";
import { type FSWatcher, watch } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  Project,
  StudioInfo,
  StudioList,
  StudioStreamEvent,
} from "@workstation/protocol";
import { provenance } from "@workstation/protocol";
import type {
  RouteHandler,
  StudioContext,
  StudioManifest,
  StudioRequest,
  StudioResponse,
  StudioTool,
} from "@workstation/studio-api";
import { build } from "rolldown";
import { z } from "zod";
import type { ConversationHost } from "../conversation/host.ts";
import {
  defineExtension,
  defineTool,
  type ToolRegistration,
} from "../engine/durable.ts";
import { unsafe } from "../engine/schema.ts";
import type { Logger } from "../logging/logger.ts";
import { writePrivateFile } from "../storage/home.ts";
import type { ToolGroupEntry } from "../tools/catalog.ts";
import { studioStyles, webFolder } from "./styles.ts";

const Manifest = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,39}$/, "lower-case letters, digits and dashes"),
  name: z.string().min(1).max(80),
  description: z.string().max(400).optional(),
  version: z.string().max(40).optional(),
  workstation: z.string().optional(),
  core: z.string().optional(),
  web: z.string().optional(),
});

const Config = z.object({
  enabled: z.record(z.string(), z.boolean()).default({}),
  folders: z.array(z.string()).default([]),
});
type Config = z.infer<typeof Config>;

/** Imports the screens may use from the app, which hands them over instead of each studio bundling its own copy. */
const SHARED = /^(react|react-dom|@workstation\/ui|lucide-react)(\/|$)/;
/** Changes to these are never a studio's code. */
const IGNORED = /(^|[/\\])(node_modules|\.git|dist|\.build)([/\\]|$)/;
const SETTLE_MS = 250;

export class StudioError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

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

export type StudioHostOptions = {
  /** Core's own studio folder, always looked in. */
  home: string;
  /** Where each studio's data folder goes. */
  data: string;
  /** Which are switched on, and the extra folders. */
  config: string;
  conversations: ConversationHost;
  log: Logger;
  /** Watch studio folders and reload on change. On by default; tests turn it off and call `reload`. */
  watch?: boolean;
};

export class StudioHost {
  readonly #options: StudioHostOptions;
  #config: Config = { enabled: {}, folders: [] };
  readonly #entries = new Map<string, Entry>();
  #closed = false;

  private constructor(options: StudioHostOptions) {
    this.#options = options;
  }

  static async open(options: StudioHostOptions): Promise<StudioHost> {
    const host = new StudioHost(options);
    try {
      host.#config = Config.parse(
        JSON.parse(await readFile(options.config, "utf8")),
      );
    } catch {
      host.#config = { enabled: {}, folders: [] };
    }
    await mkdir(options.home, { recursive: true });
    await host.scan();
    return host;
  }

  /** Finds the studios in every folder, starts those switched on, and stops those gone or switched off. */
  async scan(): Promise<void> {
    const found = new Map<
      string,
      { manifest: StudioManifest; folder: string }
    >();
    for (const parent of [this.#options.home, ...this.#config.folders]) {
      // A folder may itself be a studio, or hold studio folders.
      const candidates = [parent];
      try {
        for (const item of await readdir(parent, { withFileTypes: true }))
          if (item.isDirectory()) candidates.push(join(parent, item.name));
      } catch {
        continue;
      }
      for (const folder of candidates) {
        const manifest = await readManifest(folder);
        if (manifest === undefined || found.has(manifest.id)) continue;
        found.set(manifest.id, { manifest, folder });
      }
    }
    for (const [id, entry] of this.#entries)
      if (!found.has(id) || found.get(id)?.folder !== entry.folder) {
        await this.#stop(entry);
        this.#entries.delete(id);
      }
    for (const [id, { manifest, folder }] of found) {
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
      if (this.#config.enabled[id] === true) await this.#start(entry);
      else await this.#stop(entry);
    }
  }

  list(): StudioList {
    return {
      studios: [...this.#entries.values()].map((entry) => this.#info(entry)),
      folders: this.#config.folders,
      home: this.#options.home,
    };
  }

  get(id: string): StudioInfo {
    return this.#info(this.#entry(id));
  }

  async setEnabled(id: string, enabled: boolean): Promise<StudioInfo> {
    const entry = this.#entry(id);
    this.#config = {
      ...this.#config,
      enabled: { ...this.#config.enabled, [id]: enabled },
    };
    if (!enabled) delete this.#config.enabled[id];
    await this.#save();
    if (enabled) await this.#start(entry);
    else await this.#stop(entry);
    return this.#info(entry);
  }

  async setFolders(folders: string[]): Promise<StudioList> {
    const checked: string[] = [];
    for (const folder of folders) {
      const path = resolve(folder);
      const info = await stat(path).catch(() => undefined);
      if (info?.isDirectory() !== true)
        throw new StudioError(
          400,
          `${folder} is not a folder on this machine.`,
        );
      if (!checked.includes(path)) checked.push(path);
    }
    this.#config = { ...this.#config, folders: checked };
    await this.#save();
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
    if (this.#config.enabled[id] === true) {
      entry.changed.add("studio.json");
      await this.#flush(entry);
    }
    return this.#info(entry);
  }

  async close(): Promise<void> {
    this.#closed = true;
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
    const error = entry.error ?? entry.webError;
    return {
      id: manifest.id,
      name: manifest.name,
      description: manifest.description ?? "",
      version: manifest.version ?? "0.0.0",
      folder: entry.folder,
      enabled: this.#config.enabled[manifest.id] === true,
      ...(project === undefined ? {} : { projectId: project.id }),
      hasWeb: manifest.web !== undefined,
      ...(entry.web === undefined ? {} : { webVersion: entry.web.version }),
      ...(error === undefined ? {} : { error }),
      running: entry.running !== undefined,
    };
  }

  #project(id: string): Project | undefined {
    return this.#options.conversations
      .workspace()
      .projects.find((project) => project.studio === id);
  }

  async #save(): Promise<void> {
    await writePrivateFile(
      this.#options.config,
      `${JSON.stringify(this.#config, null, 2)}\n`,
    );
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
      await this.#options.conversations.createProject(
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
        const manifest = await readManifest(entry.folder);
        if (manifest !== undefined && manifest.id === entry.manifest.id)
          entry.manifest = manifest;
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
        await this.#buildWeb(entry);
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
      const out = await build({
        input: join(entry.folder, manifest.core),
        cwd: entry.folder,
        platform: "node",
        write: false,
        logLevel: "silent",
        external: (id) =>
          id.startsWith("node:") || id === "@workstation/studio-api",
        output: { format: "esm" },
      });
      const code = out.output[0]?.type === "chunk" ? out.output[0].code : "";
      const dir = join(this.#options.data, manifest.id, ".build");
      await mkdir(dir, { recursive: true });
      const file = join(
        dir,
        `core-${Date.now()}-${randomUUID().slice(0, 8)}.mjs`,
      );
      await writeFile(file, code);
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
      conversations: this.#conversations(entry, dataFolder),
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
        this.#options.conversations.addToolGroup(
          toolGroup(manifest, project.id, running.tools),
        );
      return running;
    } catch (error) {
      await this.#deactivate(entry, running);
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  async #deactivate(entry: Entry, running: Running): Promise<void> {
    this.#options.conversations.removeToolGroup(groupId(entry.manifest.id));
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

  /** The studio's conversations: only in its own project, found again by key in its data folder. */
  #conversations(
    entry: Entry,
    dataFolder: string,
  ): StudioContext["conversations"] {
    const host = this.#options.conversations;
    const file = join(dataFolder, "conversations.json");
    const read = async (): Promise<Record<string, number>> => {
      try {
        return JSON.parse(await readFile(file, "utf8")) as Record<
          string,
          number
        >;
      } catch {
        return {};
      }
    };
    const live = (id: number | undefined) => {
      if (id === undefined) return undefined;
      const project = this.#project(entry.manifest.id);
      const workspace = host.workspace();
      const found = workspace.conversations.find((item) => item.id === id);
      const section = workspace.sections.find(
        (item) => item.id === found?.sectionId,
      );
      return found !== undefined &&
        found.archived !== true &&
        section?.projectId === project?.id
        ? found
        : undefined;
    };
    const from = () =>
      provenance(
        { kind: "studio", id: entry.manifest.id, name: entry.manifest.name },
        "studio_event",
      );
    const open = async (key: string, title?: string) => {
      const keys = await read();
      const existing = live(keys[key]);
      if (existing !== undefined) return { id: existing.id, created: false };
      const project = this.#project(entry.manifest.id);
      const section = host
        .workspace()
        .sections.find((item) => item.projectId === project?.id);
      if (section === undefined)
        throw new Error("The studio's project has no section.");
      const created = await host.createConversation(
        { sectionId: section.id, ...(title === undefined ? {} : { title }) },
        from(),
      );
      await writePrivateFile(
        file,
        `${JSON.stringify({ ...keys, [key]: created.id }, null, 2)}\n`,
      );
      return { id: created.id, created: true };
    };
    return {
      open,
      send: async (key, text, options) => {
        const { id } = await open(key, options?.title);
        await host.send(
          id,
          { clientId: randomUUID(), text, mode: "followUp" },
          from(),
        );
        return { id };
      },
      list: async () => {
        const keys = await read();
        return Object.entries(keys).flatMap(([key, id]) => {
          const found = live(id);
          return found === undefined
            ? []
            : [{ key, id, title: found.title, busy: found.busy }];
        });
      },
    };
  }

  /** Bundles the screens; a build that fails keeps the last good bundle and says why. */
  async #buildWeb(entry: Entry): Promise<void> {
    const { manifest } = entry;
    if (manifest.web === undefined) return;
    try {
      const out = await build({
        input: join(entry.folder, manifest.web),
        cwd: entry.folder,
        write: false,
        logLevel: "silent",
        external: (id) => SHARED.test(id) || id === "@workstation/studio-api",
        transform: { jsx: "react-jsx" },
        output: {
          format: "iife",
          name: globalName(manifest.id),
          globals: (id) => `__workstationShared[${JSON.stringify(id)}]`,
          exports: "named",
        },
      });
      const code = out.output[0]?.type === "chunk" ? out.output[0].code : "";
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

/** The global a studio's screens bundle assigns itself to, which the app reads after loading it. */
export function globalName(id: string): string {
  return `__workstationStudio_${id.replace(/-/g, "_")}`;
}

const groupId = (id: string) => `studio:${id}`;

/** A studio's tool as the model calls it: the studio's id first, so two studios' tools never share a name. */
export function studioToolName(id: string, name: string): string {
  return `${id.replace(/-/g, "_")}_${name}`;
}

function toolGroup(
  manifest: StudioManifest,
  projectId: string,
  tools: StudioTool<Record<string, unknown>>[],
): ToolGroupEntry {
  const registrations: ToolRegistration[] = tools.map((tool) =>
    defineTool({
      name: studioToolName(manifest.id, tool.name),
      description: tool.description,
      parameters: unsafe<Record<string, unknown>>(tool.parameters),
      replay: "unsafe",
      execute: async (args, api, context) => {
        try {
          const result = await tool.run(args as Record<string, unknown>, {
            signal: context.abortSignal,
            conversationId: api.conversationId,
          });
          const text = typeof result === "string" ? result : result.text;
          const isError =
            typeof result === "string" ? false : result.isError === true;
          return {
            output: [{ type: "text" as const, text }],
            ...(isError ? { isError: true as const } : {}),
          };
        } catch (error) {
          return {
            output: [
              {
                type: "text" as const,
                text: `The studio's tool failed: ${messageOf(error)}`,
              },
            ],
            isError: true as const,
          };
        }
      },
    }),
  );
  return {
    id: groupId(manifest.id),
    name: manifest.name,
    description: manifest.description ?? `The ${manifest.name} studio's tools.`,
    kind: "studio",
    needsFolder: false,
    projectId,
    tools: tools.map((tool) => ({
      name: studioToolName(manifest.id, tool.name),
      label: tool.label ?? tool.name,
      description: tool.description,
      enabledByDefault: true,
    })),
    extension: defineExtension({
      name: `workstation-studio-${manifest.id}`,
      tools: registrations,
    }),
    registrations,
  };
}

async function readManifest(
  folder: string,
): Promise<StudioManifest | undefined> {
  let text: string;
  try {
    text = await readFile(join(folder, "studio.json"), "utf8");
  } catch {
    return undefined;
  }
  try {
    const parsed = Manifest.parse(JSON.parse(text));
    const strip = <T extends object>(value: T) =>
      Object.fromEntries(
        Object.entries(value).filter(([, item]) => item !== undefined),
      ) as T;
    return strip(parsed) as StudioManifest;
  } catch {
    return undefined;
  }
}

/** A file in a studio's data folder; a name that climbs out of it is refused. */
function dataPath(folder: string, name: string): string {
  const path = resolve(folder, name.endsWith(".json") ? name : `${name}.json`);
  const inside = relative(folder, path);
  if (inside === "" || inside.startsWith("..") || inside.includes(`..${sep}`))
    throw new Error(`${name} is outside the studio's data folder.`);
  return path;
}

function answerOf(response: StudioResponse): { status: number; body: unknown } {
  if (
    response !== null &&
    typeof response === "object" &&
    !Array.isArray(response) &&
    typeof (response as { status?: unknown }).status === "number" &&
    Object.keys(response).every((key) => key === "status" || key === "body")
  ) {
    const { status, body } = response as { status: number; body?: unknown };
    return { status, body: body ?? null };
  }
  return { status: 200, body: response ?? null };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Old builds of a studio's Core part, from earlier runs of Core. Removed at start, never while Core runs. */
export async function clearBuilds(data: string): Promise<void> {
  try {
    for (const item of await readdir(data, { withFileTypes: true }))
      if (item.isDirectory())
        await rm(join(data, item.name, ".build"), {
          recursive: true,
          force: true,
        });
  } catch {}
}
