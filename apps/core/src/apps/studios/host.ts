// The studio loader: finds studios in Core's studio folder and the owner's extra folders, runs the Core part of each one
// switched on in a process of its own, builds its screens for the app, and reloads both when its files change. A studio
// is held to what the owner agreed to (asks.ts). Its process keeps a crash or an endless loop from reaching Core and the other
// studios; one that crashes is started again a few times. The design note is docs/designs/studios.md.

import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type {
  ServerEvent,
  StudioActionResult,
  StudioInfo,
  StudioList,
  StudioProblem,
  StudioSave,
  StudioStreamEvent,
  UndoStudio,
} from "@workstation/protocol";
import type { StudioManifest, StudioRequest } from "@workstation/studio-api";
import type { Logger } from "../../base/logging/logger.ts";
import type { SecretStore } from "../../base/secrets/store.ts";
import { messageOf, RequestError } from "../../base/shared/errors.ts";
import { given } from "../../base/shared/given.ts";
import type { Yeses } from "../../base/storage/yeses.ts";
import type { ConversationHost } from "../../conversation/host.ts";
import type { Media } from "../../models/media/media.ts";
import { room } from "../../safety/fence/room.ts";
import { AddOns } from "./add-ons/add-ons.ts";
import { share } from "./add-ons/share.ts";
import { StudioConfig } from "./config.ts";
import { type Bringing, bring } from "./exchange/brings.ts";
import { offer, offeredIn, offerPlace, unoffer } from "./exchange/offer.ts";
import { askOther, tellUsers } from "./exchange/sharing.ts";
import { actionsOf } from "./exchange/tool-group.ts";
import { copyTemplate, studioId } from "./folders/create.ts";
import { packData } from "./folders/data-file.ts";
import { findStudios, type Look } from "./folders/find.ts";
import { StudioFolders } from "./folders/folders.ts";
import { apiMisfit, type FoundStudio } from "./manifest.ts";
import { studioProject } from "./process/conversations.ts";
import { datesIn } from "./process/dates.ts";
import { type SettingValue, StudioSettings } from "./settings.ts";
import { Studio, type StudioTiming } from "./studio.ts";

/** How often Core looks for studio folders that came, changed or went. */
const LOOK_MS = 2_000;

class StudioError extends RequestError {}

/** How long Core's own start waits for the studios. */
const OPEN_MS = 5_000;

type Listener = (
  event: Extract<ServerEvent, { type: "studios" | "studio" }>,
) => void;

type StudioHostOptions = StudioTiming & {
  /** The owner's studio folder, always looked in: new studios are made here. */
  home: string;
  /** Where studios were kept before, in the machine folder. Still looked in. */
  older?: string;
  /** Where each studio's data folder goes. */
  data: string;
  sandboxes: string;
  /** Where the save points of their code go. */
  saves: string;
  yeses: Yeses;
  /** Which are switched on, and the extra folders. */
  config: string;
  conversations: ConversationHost;
  media: Media;
  secrets: SecretStore;
  log: Logger;
} & Bringing;

export class StudioHost {
  readonly #options: StudioHostOptions;
  readonly #config: StudioConfig;
  readonly #settings: StudioSettings;
  readonly #entries = new Map<string, Studio>();
  /** Those from a link. */
  readonly addOns: AddOns;
  /** Where it looks, and what was taken off the list. */
  readonly folders: StudioFolders;
  #closed = false;
  /** What the last look found. */
  #look: Look = { found: [], places: [], removed: [], doubles: [] };
  /** Scans one after another, never two at once. */
  #scans: Promise<void> = Promise.resolve();
  #looking: NodeJS.Timeout | undefined;
  #untidy = () => {};
  readonly #listeners = new Set<Listener>();

  private constructor(options: StudioHostOptions, config: StudioConfig) {
    this.#options = options;
    this.#config = config;
    this.#settings = new StudioSettings(config, options.secrets);
    this.addOns = new AddOns({
      ...options,
      config,
      settings: this.#settings,
      files: options.localLinks === true,
      folderOf: (id) => this.#entries.get(id)?.folder,
      info: (id) => this.get(id),
      forget: async (id) => {
        await unoffer(options.conversations, id);
        await options.media.forget(id);
      },
      enable: (id, on, agreed) => this.setEnabled(id, on, { agreed }),
      agree: (id, mark) => this.#entry(id).agree(mark),
      apart: async (id, work) => {
        const turn = this.#scans.then(async () => {
          await this.#entries.get(id)?.stop();
          await work();
        });
        this.#scans = turn.catch(() => {});
        await turn.finally(() => this.scan());
      },
    });
    const { home, older, yeses } = options;
    this.folders = new StudioFolders({
      always: [home, ...(older === undefined ? [] : [older])],
      config,
      settings: this.#settings,
      yeses,
      addOns: this.addOns,
      look: () => this.#look,
      folderOf: (id) => this.#entries.get(id)?.folder,
      enable: (id, on, agreed) => this.setEnabled(id, on, { agreed }),
      scan: () => this.scan(),
    });
  }

  static async open(options: StudioHostOptions): Promise<StudioHost> {
    const host = new StudioHost(
      options,
      await StudioConfig.open(options.config, options.log),
    );
    await mkdir(options.home, { recursive: true });
    // One that is slow to start does not hold up Core.
    await Promise.race([host.scan(), delay(OPEN_MS)]);
    if (options.watch !== false) host.#lookLater();
    host.#untidy = room.tidies(() => {
      for (const { core } of host.#entries.values()) core.tidy();
    });
    return host;
  }

  /** Looks for studio folders now and then: a look reads a few small files, and works where watching a folder does not. */
  #lookLater(): void {
    if (this.#closed) return;
    this.#looking = setTimeout(async () => {
      const look = await this.#find();
      if (JSON.stringify(look) !== JSON.stringify(this.#look) && !this.#closed)
        await this.scan().catch((error: unknown) =>
          this.#options.log.warn("could not take the studios", { error }),
        );
      this.#lookLater();
    }, LOOK_MS);
    this.#looking.unref();
  }

  #find(): Promise<Look> {
    return findStudios(this.folders.all, this.#config.removed);
  }

  /** Finds the studios in every folder, starts those switched on, and stops those gone or switched off. */
  scan(): Promise<void> {
    const scan = this.#scans.then(async () => {
      this.#look = await this.#find();
      await this.#take(this.#look.found);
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
        await entry.stop();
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
      if (entry.enabled) starts.push(entry.start());
    }
    await Promise.all(starts);
  }

  /** Why the studio.json in a folder cannot be read, if it cannot. */
  #unreadable(folder: string): string | undefined {
    return this.#look.found.find((item) => item.folder === folder)?.error;
  }

  list(): StudioList {
    const entries = [...this.#entries.values()];
    const { found, places, doubles } = this.#look;
    return {
      studios: entries.map((entry) => entry.info()),
      places,
      doubles,
      folders: this.#config.folders,
      home: this.#options.home,
      unreadable: found.flatMap(({ folder, error }) =>
        error === undefined || entries.some((item) => item.folder === folder)
          ? []
          : [{ folder, error }],
      ),
    };
  }

  /**
   * Sends the list now and whenever a studio comes, goes or is switched, a studio's info when it changes (a rebuild, a
   * reload, an error), and the events the Core parts emit.
   */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    listener({ type: "studios", list: this.list() });
    return () => this.#listeners.delete(listener);
  }

  #tellList(): void {
    this.#send({ type: "studios", list: this.list() });
  }

  get(id: string): StudioInfo {
    return this.#entry(id).info();
  }

  /**
   * `agreed` is the mark of what the person was shown it asks for, when they said yes to that, and `moveTo` where they
   * were shown its project goes.
   */
  async setEnabled(
    id: string,
    enabled: boolean,
    {
      agreed,
      moveTo,
    }: { agreed?: string | undefined; moveTo?: string | undefined } = {},
  ): Promise<StudioInfo> {
    const entry = this.#entry(id);
    const waited = entry.waits && entry.core.running;
    if (agreed !== undefined) await entry.agree(agreed);
    if (moveTo !== undefined) await entry.follow(moveTo);
    await this.#config.setOn(id, enabled);
    if (enabled) await entry.start();
    else await entry.stop();
    if (enabled && waited && !entry.waits) await entry.reload();
    await this.#bring();
    return entry.info();
  }

  /**
   * Sets a studio's settings; null goes back to the default, or takes a secret away. A folder the person chooses here is
   * their yes to it; one an agent sets waits for that.
   */
  async set(
    id: string,
    change: Record<string, SettingValue | null>,
    byPerson = false,
  ): Promise<StudioInfo> {
    const entry = this.#entry(id);
    const before = entry.asks;
    await this.#settings.set(entry.manifest, change);
    const { asks } = entry;
    if (asks !== undefined && asks.mark !== before?.mark) {
      if (byPerson && before?.agreed !== false) await entry.agree(asks.mark);
      if (entry.enabled) await entry.reload();
    } else entry.core.settingsChanged();
    this.#tellList();
    return entry.info();
  }

  /** Its tools, and where else than in its own project they are on. */
  offeredIn(id: string) {
    return offeredIn(this.#options.conversations, id);
  }

  /** The name of the project meant, or "everywhere". */
  offerPlace(to: string): string {
    const project = offerPlace(this.#options.conversations, to);
    return project === undefined ? to : `in ${project.name}`;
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
        const project = studioProject(this.#options.conversations, id);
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

  /** Makes a studio from the template, in the owner's studio folder unless `folder` says where, and switches it on. */
  async create(input: {
    name: string;
    description?: string;
    folder?: string;
    conversationId: number;
  }): Promise<StudioInfo> {
    const id = studioId(input.name);
    const folder = input.folder ?? join(this.#options.home, id);
    if (
      this.#entries.has(id) ||
      (await stat(folder).catch(() => undefined)) !== undefined
    )
      throw new StudioError(
        409,
        `There is already a studio ${id}, or something at ${folder}.`,
      );
    const removed = this.#look.removed.find((one) => one.id === id);
    if (removed !== undefined)
      throw new StudioError(
        409,
        `The person removed a studio ${id}, in ${removed.folder}. Take another name, or they add that folder again in Preferences, Studios & widgets.`,
      );
    await this.#config.putBack(folder);
    await copyTemplate(folder, {
      id,
      name: input.name,
      description: input.description ?? "",
    });
    await this.#config.setMadeIn(id, input.conversationId);
    if (input.folder !== undefined)
      await this.#config.setFolders([...this.#config.folders, folder]);
    await this.scan();
    return this.setEnabled(id, true);
  }

  /** The conversation an agent made the studio in, if one did. */
  madeIn(id: string): number | undefined {
    return this.#config.madeIn(id);
  }

  /** Someone has one of its screens open: it stays awake for a while. */
  open(id: string): Promise<void> {
    return this.#entry(id).core.open();
  }

  /** A studio's newest errors, newest first. */
  problems(id: string): readonly StudioProblem[] {
    return this.#entry(id).problems.list;
  }

  /** The bundle of a studio's screens, and their styles: the Tailwind classes they use, and their own CSS. */
  web(id: string): { code: string; css: string } {
    return this.#entry(id).web.bundle();
  }

  /** The page of a widget it brings as a file. */
  widgetPage(id: string, widget: string, dark: boolean): Promise<string> {
    return this.#entry(id).widgets.page(widget, dark);
  }

  /** Calls one of a running studio's routes. */
  async call(
    id: string,
    request: Omit<StudioRequest, "params">,
  ): Promise<{ status: number; body: unknown }> {
    const entry = this.#entry(id);
    if (!entry.enabled)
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

  /** Does one of its actions for the person. */
  async act(
    id: string,
    name: string,
    args: Record<string, unknown>,
  ): Promise<StudioActionResult> {
    const { core } = this.#entry(id);
    if (!actionsOf(core.tools).some((action) => action.name === name))
      throw new StudioError(404, `${id} has no action ${name} now.`);
    try {
      return await core.tool({ name, args, conversationId: undefined });
    } catch (error) {
      return { text: messageOf(error), isError: true };
    }
  }

  /** Takes back the newest change, or the step given; or does again what was taken back. */
  async undo(id: string, which: UndoStudio): Promise<StudioActionResult> {
    const { redo = false } = which;
    try {
      const done = await this.#entry(id).core.undo({
        redo,
        ...given({ id: which.step }),
      });
      if (done === undefined)
        return {
          text: redo ? "Nothing to redo." : "Nothing to undo.",
          isError: true,
        };
      const what = redo ? "Done again" : "Undone";
      return {
        text: done.label === "" ? `${what}.` : `${what}: ${done.label}`,
        ...given({ step: done.step }),
      };
    } catch (error) {
      return { text: messageOf(error), isError: true };
    }
  }

  /** The save points of its code, newest first. */
  saves(id: string): Promise<StudioSave[]> {
    return this.#entry(id).saved();
  }

  /** Puts its code back as it was at a save point; gives what became of it, and the files that would not go back. */
  async back(id: string, save: number): Promise<string[]> {
    return this.#entry(id).back(save);
  }

  /** Stops one of its jobs. */
  async stopJob(id: string, job: number): Promise<void> {
    if (!(await this.#entry(id).core.stopJob(job)))
      throw new StudioError(404, "That job is not under way any more.");
  }

  /** Stops the jobs of every studio. */
  async stopJobs(): Promise<void> {
    await Promise.all(
      [...this.#entries.values()].flatMap(({ core }) =>
        core.jobs
          .filter((job) => job.endedAt === undefined)
          .map((job) => core.stopJob(job.id).catch(() => false)),
      ),
    );
  }

  /** The process of each studio that runs, with the studio's name. */
  processes(): Map<number, string> {
    return new Map(
      [...this.#entries.values()].flatMap(({ core, manifest }) =>
        core.pid === undefined ? [] : [[core.pid, manifest.name] as const],
      ),
    );
  }

  /** The days that matter in the studios that are on. */
  async dates() {
    const on = [...this.#entries.values()].filter(({ enabled }) => enabled);
    const lists = await Promise.all(
      on.map(async (entry) => {
        const { id, projectId } = entry.info();
        const from = given({ studio: id, projectId });
        return (await datesIn(entry.dataFolder)).map((date) => ({
          ...date,
          ...from,
          studio: id,
        }));
      }),
    );
    return lists.flat();
  }

  /** Its data as one file, for the caller to send and remove with its folder. */
  async packData(id: string): Promise<string> {
    const { manifest, dataFolder } = this.#entry(id);
    return packData(manifest, dataFolder);
  }

  /** Its code as others would get it; with the `mark` of what was shown, also as a file, as `packData` gives. */
  share(id: string, mark?: string) {
    return share(this.#entry(id), this.#options.secrets.allValues(), mark);
  }

  takeData(id: string, file: string): Promise<string> {
    return this.#entry(id).takeData(file);
  }

  /** Shows one of its screens to a person who has the conversation, or the studio, open. */
  show(
    id: string,
    view: Omit<Extract<StudioStreamEvent, { kind: "show" }>, "kind">,
  ): void {
    const entry = this.#entry(id);
    if (!entry.enabled)
      throw new StudioError(409, `${entry.manifest.name} is switched off.`);
    entry.publish({ kind: "show", ...view });
  }

  /** Reloads a studio now, as a change to its files would: for tests, and the studios page's reload button. */
  async reload(id: string): Promise<StudioInfo> {
    const entry = this.#entry(id);
    if (entry.enabled) {
      await entry.reload();
      await this.#bring();
    }
    return entry.info();
  }

  async close(): Promise<void> {
    this.#closed = true;
    for (const entry of this.#entries.values()) entry.close();
    clearTimeout(this.#looking);
    this.#untidy();
    await Promise.all([...this.#entries.values()].map((it) => it.stop()));
    await this.#scans;
  }

  #entry(id: string): Studio {
    const entry = this.#entries.get(id);
    if (entry === undefined)
      throw new StudioError(404, `There is no studio ${id}.`);
    return entry;
  }

  #send(event: Parameters<Listener>[0]): void {
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {}
    }
  }

  #makeEntry(manifest: StudioManifest, folder: string): Studio {
    return new Studio(manifest, folder, {
      ...this.#options,
      config: this.#config,
      settings: this.#settings,
      unreadable: (at) => this.#unreadable(at),
      publish: (id, event) => this.#send({ type: "studio", id, event }),
      use: (by, use, args) => askOther(this.#entries, by, use, args),
      dataChanged: (id) => tellUsers(this.#entries, id),
    });
  }
}
