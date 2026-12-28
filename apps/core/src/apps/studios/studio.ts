// One studio: its manifest and folder, its Core part and screens, and what is done to it, one thing after another. The
// loader (host.ts) finds them and says which are on.

import { type FSWatcher, watch } from "node:fs";
import { join } from "node:path";
import type {
  Project,
  StudioAsks,
  StudioInfo,
  StudioJobInfo,
  StudioMove,
  StudioSave,
  StudioStreamEvent,
} from "@workstation/protocol";
import type { StudioManifest, StudioUse } from "@workstation/studio-api";
import type { Logger } from "../../base/logging/logger.ts";
import { RequestError } from "../../base/shared/errors.ts";
import { given } from "../../base/shared/given.ts";
import type { Yeses } from "../../base/storage/yeses.ts";
import type { ConversationHost } from "../../conversation/host.ts";
import type { Media } from "../../models/media/media.ts";
import { WebPart } from "./build/web-part.ts";
import { WidgetFiles } from "./build/widget-files.ts";
import type { StudioConfig } from "./config.ts";
import { askedBy, asksOf } from "./exchange/asks.ts";
import { hasScreens, partsOf, widgetsOf } from "./exchange/brings.ts";
import { actionsOf } from "./exchange/tool-group.ts";
import { unpackData } from "./folders/data-file.ts";
import { moveOf } from "./folders/moves.ts";
import { Saves } from "./folders/saves.ts";
import { apiMisfit, readStudio } from "./manifest.ts";
import { Problems } from "./problems.ts";
import { studioProject } from "./process/conversations.ts";
import { CorePart } from "./process/core-part.ts";
import type { RestTimes } from "./process/rest.ts";
import { DATA_CHANGED } from "./process/wire.ts";
import type { StudioSettings } from "./settings.ts";

/** Changes to these are never a studio's code. */
const IGNORED = /(^|[/\\])(node_modules|\.git|dist|\.build)([/\\]|$)/;

const SETTLE_MS = 250;

export type StudioTiming = {
  /** Notice new and removed studio folders, and reload on change. On by default; tests turn it off and call `reload`. */
  watch?: boolean;
  pauses?: readonly number[];
  stuckMs?: number;
  /** When one that nothing needs ends its process. */
  rest?: RestTimes;
  /** For tests: an add-on's link may be a repository on this computer. */
  localLinks?: boolean;
};

type StudioOptions = StudioTiming & {
  /** Where each studio's data folder goes. */
  data: string;
  /** Where the sandboxes' own folders are. */
  sandboxes: string;
  /** Where the save points of their code go. */
  saves: string;
  /** The person's yes to what each asks for, on this computer. */
  yeses: Yeses;
  config: StudioConfig;
  settings: StudioSettings;
  conversations: ConversationHost;
  media: Media;
  log: Logger;
  /** Why the studio.json in a folder cannot be read, if it cannot. */
  unreadable(folder: string): string | undefined;
  publish(id: string, event: StudioStreamEvent): void;
  /** Asks another studio for what it offers, for the one named. */
  use(by: string, use: StudioUse, args: unknown): Promise<unknown>;
  /** Its data changed: those that use it are told. */
  dataChanged(id: string): void;
};

/** What waits and runs first, then what ended, newest first. */
const jobsShown = (jobs: readonly StudioJobInfo[]): StudioJobInfo[] => [
  ...jobs.filter((job) => job.endedAt === undefined),
  ...jobs.filter((job) => job.endedAt !== undefined).toReversed(),
];

export class Studio {
  readonly #options: StudioOptions;
  manifest: StudioManifest;
  readonly folder: string;
  /** The programs it needs that are not installed. */
  missing: readonly string[] = [];
  readonly core: CorePart;
  readonly web = new WebPart();
  readonly problems = new Problems();
  readonly widgets = new WidgetFiles(this);
  readonly #saves: Saves;
  readonly dataFolder: string;
  #watcher: FSWatcher | undefined;
  #timer: NodeJS.Timeout | undefined;
  readonly #changed = new Set<string>();
  /** What is done to it, one after another: never two starts or stops at once. */
  #queue: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(
    manifest: StudioManifest,
    folder: string,
    options: StudioOptions,
  ) {
    this.manifest = manifest;
    this.folder = folder;
    this.#options = options;
    this.dataFolder = join(options.data, manifest.id);
    this.#saves = new Saves(options.saves, manifest.id);
    this.core = new CorePart({
      id: manifest.id,
      studio: () => this,
      dataFolder: this.dataFolder,
      scratch: join(options.sandboxes, `studio-${manifest.id}`),
      conversations: options.conversations,
      media: options.media,
      settings: () => options.settings.values(this.manifest),
      log: options.log,
      problems: this.problems,
      event: (type, data) => {
        this.publish({ kind: "event", type, data });
        if (type === DATA_CHANGED && data === null)
          options.dataChanged(this.id);
      },
      use: (use, args) => options.use(this.manifest.name, use, args),
      changed: () => this.publishInfo(),
      jobEnded: ({ label, state, text, startedAt, endedAt = Date.now() }) =>
        options.conversations.answerLog.activity?.add({
          at: endedAt,
          kind: "job",
          title: `${this.manifest.name}: ${label}`,
          outcome:
            state === "done"
              ? "answered"
              : state === "failed"
                ? "failed"
                : "stopped",
          ...given({ text }),
          ...(startedAt === undefined ? {} : { ms: endedAt - startedAt }),
        }),
      started: () => {
        options.dataChanged(this.id);
        options.yeses.record.again({
          kind: "ran",
          who: `Studio ${manifest.name}`,
          text: "Its Core part started",
          outcome: "done",
          subject: `studio:${manifest.id}`,
        });
      },
      turn: (work) => this.turn(work),
      pauses: options.pauses,
      stuckMs: options.stuckMs,
      rest: options.rest,
    });
  }

  get id(): string {
    return this.manifest.id;
  }

  get enabled(): boolean {
    return this.#options.config.isOn(this.id);
  }

  /** What it asks for, and whether the person agreed to exactly that. */
  get asks(): StudioAsks | undefined {
    return askedBy(this.manifest, this.#options);
  }

  get waits(): boolean {
    return this.asks?.agreed === false;
  }

  /** Where its project would go, when that is still where the studio was before. */
  get move(): StudioMove | undefined {
    const { settings } = this.#options;
    return moveOf(
      this,
      this.project,
      asksOf(this.manifest, settings.values(this.manifest)),
    );
  }

  /** The person agreed that its project moves to the place they were shown. */
  async follow(to: string): Promise<void> {
    const { move, project } = this;
    if (project === undefined || move?.to !== to)
      throw new RequestError(
        409,
        "Where it would work has changed. Look again.",
      );
    await this.#options.conversations.projects.updateProject(
      project.id,
      {
        folders: [
          to,
          ...project.folders.filter((path) => !move.from.includes(path)),
        ],
      },
      to,
    );
  }

  /** Keeps the person's yes to what they were shown. */
  async agree(mark: string): Promise<void> {
    const { asks } = this;
    if (asks?.mark !== mark)
      throw new RequestError(409, "What it asks for has changed. Look again.");
    await this.#options.yeses.set(
      `studio:${this.id}`,
      mark,
      asks.words.join("\n"),
    );
  }

  get project(): Project | undefined {
    return studioProject(this.#options.conversations, this.id);
  }

  info(): StudioInfo {
    const { manifest, core, web, enabled, project } = this;
    const error =
      this.#options.unreadable(this.folder) ??
      (enabled ? apiMisfit(manifest) : undefined) ??
      (enabled && this.waits
        ? core.running
          ? "It asks for something new. Until you agree, it runs as it was."
          : "It waits for your yes to what it asks for: Preferences, Studios & widgets."
        : undefined) ??
      core.error ??
      web.error;
    return {
      id: manifest.id,
      name: manifest.name,
      description: manifest.description ?? "",
      version: manifest.version ?? "0.0.0",
      folder: this.folder,
      enabled,
      hasWeb: manifest.web !== undefined,
      parts: partsOf(manifest),
      running: core.running,
      ...given({
        resting: core.resting ? (true as const) : undefined,
        card: manifest.card,
        asks: this.asks,
        move: this.move,
        from: this.#options.config.installed(this.id)?.url,
        offers: manifest.offers,
        jobs: core.jobs.length === 0 ? undefined : jobsShown(core.jobs),
        projectId: project?.id,
        settings:
          manifest.settings === undefined
            ? undefined
            : this.#options.settings.shown(manifest),
        commands: manifest.commands,
        actions: actionsOf(core.tools),
        widgets: widgetsOf(manifest, this.widgets.version),
        webVersion: web.version,
        error,
        missing: this.missing.length === 0 ? undefined : [...this.missing],
      }),
    };
  }

  publish(event: StudioStreamEvent): void {
    this.#options.publish(this.id, event);
  }

  publishInfo(): void {
    this.publish({ kind: "info", studio: this.info() });
  }

  /** Runs `work` after what is already being done to it. */
  turn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#queue.then(work);
    this.#queue = turn.then(
      () => {},
      (error: unknown) =>
        this.#options.log.error(`studio ${this.id} failed`, { error }),
    );
    return turn;
  }

  /** Starts it once it is switched on: its project, its Core part, its screens, and the watch on its folder. */
  start(): Promise<void> {
    return this.turn(async () => {
      // One that crashed starts again on its own, or not until it changes.
      if (this.#closed || this.core.crashed) return;
      const { manifest } = this;
      // One with no code of its own, only skills or hooks, needs no place to work in.
      if (
        (manifest.core !== undefined || hasScreens(manifest)) &&
        this.project === undefined
      )
        await this.#options.conversations.projects.createProject(
          { name: manifest.name, folders: [this.folder], icon: "layers" },
          { studio: manifest.id },
        );
      if (!this.core.running && manifest.core !== undefined)
        this.#changed.add(manifest.core);
      if (this.web.version === undefined && manifest.web !== undefined)
        this.#changed.add(manifest.web);
      await this.#apply();
      this.#watch();
    });
  }

  stop(): Promise<void> {
    clearTimeout(this.#timer);
    this.#watcher?.close();
    this.#watcher = undefined;
    this.core.hurry();
    return this.turn(async () => {
      await this.core.stop();
      this.#changed.clear();
      this.web.drop();
      this.publishInfo();
      this.#options.dataChanged(this.id);
    });
  }

  /** Puts the data in `file` in place of its own; gives where the old data went. */
  takeData(file: string): Promise<string> {
    return this.turn(async () => {
      const { running } = this.core;
      await this.core.stop();
      try {
        return await unpackData(this.id, file, this.dataFolder);
      } finally {
        if (running) await this.core.load();
        this.publishInfo();
      }
    });
  }

  saved(): Promise<StudioSave[]> {
    return this.turn(() => this.#saves.list(this.folder));
  }

  /** Puts its code back as it was at a save point, and loads it. */
  async back(save: number): Promise<string[]> {
    const left = await this.turn(() =>
      this.#saves.back(this.folder, save, this.manifest.version ?? "0.0.0"),
    );
    if (this.enabled) await this.reload();
    return left;
  }

  /** Stops it for good. */
  close(): void {
    this.#closed = true;
    this.core.close();
  }

  /** Reloads it now, as a change to its files would. */
  reload(): Promise<void> {
    this.#changed.add("studio.json");
    return this.#flush();
  }

  #watch(): void {
    if (this.#watcher !== undefined || this.#options.watch === false) return;
    try {
      this.#watcher = watch(this.folder, { recursive: true }, (_, name) => {
        if (name === null || IGNORED.test(name)) return;
        this.#changed.add(name);
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => void this.#flush(), SETTLE_MS);
      });
      this.#watcher.on("error", () => {});
    } catch (error) {
      this.#options.log.warn(`cannot watch studio ${this.id}`, { error });
    }
  }

  /** Applies the changes collected since the last flush. */
  #flush(): Promise<void> {
    return this.turn(() => this.#apply()).catch(() => {});
  }

  /** Takes a new manifest, Core part or screens, in that order. */
  async #apply(): Promise<void> {
    const changed = [...this.#changed];
    this.#changed.clear();
    if (changed.length === 0 || this.#closed) return;
    if (changed.includes("studio.json")) {
      const now = await readStudio(this.folder);
      if (now?.manifest?.id === this.id) {
        this.manifest = now.manifest;
        this.missing = now.missing ?? [];
      }
    }
    const { manifest, web } = this;
    const misfit = apiMisfit(manifest);
    if (misfit !== undefined) {
      this.problems.add("start", "It cannot run", misfit);
      this.publishInfo();
      return;
    }
    if (this.waits) {
      this.publishInfo();
      return;
    }
    if (
      changed.some((name) => name === "studio.json" || this.widgets.has(name))
    )
      this.widgets.changed();
    const inWeb = (name: string) =>
      manifest.web !== undefined &&
      name.split(/[/\\]/)[0] === manifest.web.split("/")[0];
    if (
      manifest.core !== undefined &&
      changed.some((name) => !inWeb(name) && !this.widgets.has(name))
    )
      await this.core.load();
    if (
      manifest.web !== undefined &&
      (web.version === undefined ||
        changed.some(inWeb) ||
        changed.includes("studio.json"))
    )
      await web.build(manifest, this.folder, this.problems, this.#options.log);
    this.publishInfo();
    if (
      (this.core.error ??
        web.error ??
        this.#options.unreadable(this.folder)) === undefined
    )
      await this.#saves
        .save(this.folder, {
          version: manifest.version ?? "0.0.0",
          worked: true,
        })
        .catch((error: unknown) =>
          this.#options.log.warn(`could not keep the code of ${this.id}`, {
            error,
          }),
        );
  }
}
