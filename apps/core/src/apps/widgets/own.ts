// The owner's own widgets: `widgets/<name>.astro`, an Astro component that also says what it is
// (base/shared/widget-source.ts), with its data beside it in `<name>.json`. Whatever writes either file, an agent, a script
// or the owner, changes the widget where it shows. One may name a command that makes its data; it runs only while a page
// is open and the owner allowed it.
//
//   ---
//   export const title = "Disk space";
//   export const icon = "hard-drive";
//   export const size = [4, 2];
//   export const conversation = 12;
//   export const refresh = "df --output=pcent / | tail -1";
//   export const every = 10;
//   ---
//   <strong>{widget.data}</strong>
import { type FSWatcher, watch } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  OWN_WIDGET,
  type OwnWidget,
  WIDGET_DATA_MOST,
  WIDGET_SIZE,
} from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { messageOf, RequestError } from "../../base/shared/errors.ts";
import { fingerprint } from "../../base/shared/fingerprint.ts";
import { given } from "../../base/shared/given.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import {
  parseWidget,
  type WidgetFile,
} from "../../base/shared/widget-source.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asRecord, readOrSetAside } from "../../base/storage/json-file.ts";
import type { RunRecord } from "../../base/storage/run-record.ts";
import { endedWith, runBash } from "../../safety/fence/bash.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { CompiledWidgets } from "./compiled.ts";
import { widgetPage } from "./page.ts";
import { ShippedWidgets } from "./shipped.ts";

const WIDGET_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MOST_PAGE = 200_000;
/** How often it looks which commands are due. */
const LOOK_MS = 5_000;
const COMMAND_MS = 60_000;
/** A save is often several events. */
const QUIET_MS = 150;

type Entry = { info: OwnWidget; file: WidgetFile | undefined };

type Options = {
  folder: string;
  /** Where the owner's yeses are kept. */
  yeses: string;
  log: Logger;
  /** Where what ran is written down. */
  record?: RunRecord | undefined;
  /** Follows the folder. */
  watch?: boolean;
  /** Told when the list changed, and of new data. */
  onList: () => void;
  onData: (id: string, data: unknown) => void;
};

export class OwnWidgets {
  readonly #options: Options;
  readonly #shipped: ShippedWidgets;
  #entries = new Map<string, Entry>();
  readonly #data = new Map<string, unknown>();
  #yeses: Record<string, string> = {};
  readonly #ran = new Map<string, { at: number; hash: string }>();
  readonly #failed = new Map<string, string>();
  readonly #compiled = new CompiledWidgets();
  /** What is wrong with the code of one, for the version it has now. */
  readonly #wrong = new Map<string, { version: string; problem: string }>();
  readonly #end = new AbortController();
  #watcher: FSWatcher | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #soon: ReturnType<typeof setTimeout> | undefined;
  #reading: Promise<void> = Promise.resolve();

  private constructor(options: Options, shipped: ShippedWidgets) {
    this.#options = options;
    this.#shipped = shipped;
  }

  static async open(options: Options): Promise<OwnWidgets> {
    await mkdir(options.folder, { recursive: true });
    const own = new OwnWidgets(
      options,
      await ShippedWidgets.settle(options.folder),
    );
    own.#yeses =
      readOrSetAside(options.yeses, asRecord<string>, options.log) ?? {};
    await own.read();
    if (options.watch !== false) await own.#follow();
    return own;
  }

  get list(): OwnWidget[] {
    return [...this.#entries.values()].map(({ info }) => info);
  }

  /** The data of each that has some, by widget ID. */
  get data(): ReadonlyMap<string, unknown> {
    return this.#data;
  }

  /** One as its file has it, or a 404. */
  get(name: string): { info: OwnWidget; file: WidgetFile } {
    const { info, file } = this.#entry(name);
    if (file === undefined)
      throw new RequestError(400, info.problem ?? "It cannot be read.");
    return { info, file };
  }

  #entry(name: string): Entry {
    const entry = this.#entries.get(name);
    if (entry === undefined) throw new RequestError(404, "No such widget.");
    return entry;
  }

  has(name: string): boolean {
    return this.#entries.has(name);
  }

  /** Reads the folder again, one reading after another. */
  read(): Promise<void> {
    this.#reading = this.#reading.then(() => this.#read()).catch(() => {});
    return this.#reading;
  }

  /** The page of one, or an empty one where its code is wrong, which its problem then says. */
  async page(name: string, dark: boolean): Promise<string> {
    const { info, file } = this.#entry(name);
    if (file === undefined) return "";
    try {
      return widgetPage(await this.#compiled.of(name, file.source), dark);
    } catch (error) {
      const problem = messageOf(error);
      if (this.#wrong.get(name)?.problem !== problem) {
        this.#wrong.set(name, { version: info.version, problem });
        await this.read();
      }
      return "";
    }
  }

  async write(name: string, source: string): Promise<OwnWidget> {
    if (!WIDGET_NAME.test(name))
      throw new RequestError(
        400,
        "A widget's name is lowercase letters, digits and -.",
      );
    const text = `${source.trim()}\n`;
    if (text.length > MOST_PAGE)
      throw new RequestError(400, "A widget's file is at most 200 KB.");
    const parsed = parseWidget(text);
    if ("problem" in parsed) throw new RequestError(400, parsed.problem);
    try {
      await this.#compiled.of(name, text);
    } catch (error) {
      throw new RequestError(400, messageOf(error));
    }
    await mkdir(this.#options.folder, { recursive: true });
    await writePrivateFile(this.#path(name, "astro"), text);
    await this.read();
    return this.get(name).info;
  }

  async setData(name: string, data: unknown): Promise<void> {
    this.get(name);
    const text = JSON.stringify(data);
    if (text.length > WIDGET_DATA_MOST)
      throw new RequestError(400, "A widget's data is at most 100 KB.");
    await writePrivateFile(this.#path(name, "json"), `${text}\n`);
    await this.read();
  }

  async remove(name: string): Promise<void> {
    this.#entry(name);
    for (const kind of ["astro", "json"] as const)
      await rm(this.#path(name, kind), { force: true });
    await this.read();
  }

  /** Puts one that came with Workstation back as it came, also one that was deleted. */
  async original(name: string): Promise<OwnWidget> {
    if (!this.#shipped.has(name))
      throw new RequestError(400, "It did not come with Workstation.");
    await this.#shipped.original(name);
    await this.read();
    return this.get(name).info;
  }

  /** The owner's word on a widget's command: a yes to it as it is with this fingerprint, and nothing else. */
  async allow(name: string, on: boolean, hash: string): Promise<void> {
    const { refresh } = this.get(name).info;
    if (refresh === undefined)
      throw new RequestError(400, "It runs no command.");
    if (on && refresh.hash !== hash)
      throw new RequestError(409, "The widget changed meanwhile. Look again.");
    this.#options.record?.add({
      kind: on ? "yes" : "no",
      who: "You",
      text: `${on ? "Allowed" : "Took back your yes to"} the command of the widget ${name}\n${refresh.command}`,
      subject: `widget:${name}`,
    });
    const { [name]: _was, ...others } = this.#yeses;
    this.#yeses = on ? { ...others, [name]: hash } : others;
    await writePrivateFile(
      this.#options.yeses,
      `${JSON.stringify(this.#yeses)}\n`,
    );
    await this.read();
    if (on) await this.#run(name);
  }

  /** Runs the commands that are due now and, until the last page closes, each time they are again. */
  wake(): void {
    if (this.#timer !== undefined) return;
    this.#timer = setInterval(() => this.#runDue(), LOOK_MS);
    this.#timer.unref();
    this.#runDue();
  }

  rest(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  close(): void {
    this.rest();
    clearTimeout(this.#soon);
    this.#watcher?.close();
    this.#end.abort();
  }

  #path(name: string, kind: "astro" | "json"): string {
    return join(this.#options.folder, `${name}.${kind}`);
  }

  async #follow(): Promise<void> {
    const { folder, log } = this.#options;
    try {
      await mkdir(folder, { recursive: true });
      this.#watcher = watch(folder, () => {
        clearTimeout(this.#soon);
        this.#soon = setTimeout(
          () => inBackground(this.read(), log, "read the widgets"),
          QUIET_MS,
        );
      });
      this.#watcher.on("error", () => {});
    } catch (error) {
      log.warn("cannot watch the widgets", { error });
    }
  }

  async #read(): Promise<void> {
    const files = await readdir(this.#options.folder).catch((): string[] => []);
    const names = files
      .filter((file) => file.endsWith(".astro"))
      .map((file) => file.slice(0, -6))
      .filter((name) => WIDGET_NAME.test(name))
      .sort();
    const found = await Promise.all(
      names.map(async (name): Promise<[string, Entry]> => {
        const text = await readOpen(this.#path(name, "astro")).catch(() => "");
        return [name, await this.#described(name, text)];
      }),
    );
    const before = JSON.stringify(this.list);
    this.#entries = new Map(found);
    for (const name of names) {
      const id = `${OWN_WIDGET}${name}`;
      // One whose command runs has its data from that.
      if (this.#entries.get(name)?.info.refresh?.state === "on") continue;
      const text = files.includes(`${name}.json`)
        ? await readOpen(this.#path(name, "json")).catch(() => "")
        : "";
      if (text === "" || text.length > WIDGET_DATA_MOST * 2) continue;
      try {
        this.#tell(id, JSON.parse(text));
      } catch {
        // Half written: the rest of it is another change.
      }
    }
    for (const id of this.#data.keys())
      if (!this.#entries.has(id.slice(OWN_WIDGET.length)))
        this.#data.delete(id);
    this.#compiled.keep(this.#entries);
    if (JSON.stringify(this.list) !== before) this.#options.onList();
  }

  async #described(name: string, text: string): Promise<Entry> {
    const file = parseWidget(text);
    const id = `${OWN_WIDGET}${name}`;
    const version = await fingerprint(text, undefined, "");
    const path = this.#path(name, "astro");
    const shipped = given({ shipped: this.#shipped.of(name, text) });
    if ("problem" in file)
      return {
        info: {
          id,
          title: name,
          size: WIDGET_SIZE,
          version,
          path,
          ...shipped,
          ...file,
        },
        file: undefined,
      };
    const { title, icon, size, conversation } = file;
    const wrong = this.#wrong.get(name);
    if (wrong !== undefined && wrong.version !== version)
      this.#wrong.delete(name);
    const command = file.refresh;
    const hash =
      command === undefined
        ? ""
        : await fingerprint(command, command, this.#options.folder);
    const agreed = this.#yeses[name];
    return {
      info: {
        id,
        title,
        size,
        version,
        path,
        ...shipped,
        ...given({
          icon,
          conversation,
          problem: this.#wrong.get(name)?.problem ?? this.#failed.get(name),
        }),
        ...(command === undefined
          ? {}
          : {
              refresh: {
                command,
                minutes: file.every,
                hash,
                state:
                  agreed === hash
                    ? "on"
                    : agreed === undefined
                      ? "off"
                      : "changed",
              },
            }),
      },
      file,
    };
  }

  #tell(id: string, data: unknown): void {
    if (
      this.#data.has(id) &&
      JSON.stringify(this.#data.get(id)) === JSON.stringify(data)
    )
      return;
    this.#data.set(id, data);
    this.#options.onData(id, data);
  }

  #runDue(): void {
    for (const [name, { info }] of this.#entries) {
      const { refresh } = info;
      if (refresh?.state !== "on") continue;
      const last = this.#ran.get(name);
      if (
        last?.hash !== refresh.hash ||
        Date.now() - last.at >= refresh.minutes * 60_000
      )
        inBackground(
          this.#run(name),
          this.#options.log,
          `refresh the widget ${name}`,
        );
    }
  }

  /** Runs one's command and takes what it writes as its data: JSON, else the text. */
  async #run(name: string): Promise<void> {
    const refresh = this.#entries.get(name)?.info.refresh;
    if (refresh?.state !== "on") return;
    // Marked first, so a slow one is not started twice.
    this.#ran.set(name, { at: Date.now(), hash: refresh.hash });
    const limit = AbortSignal.timeout(COMMAND_MS);
    let problem: string | undefined;
    try {
      // What the command names may have changed since the folder was read.
      const { folder } = this.#options;
      if (
        (await fingerprint(refresh.command, refresh.command, folder)) !==
        refresh.hash
      )
        return await this.read();
      const { code, out, err } = await runBash(refresh.command, {
        cwd: folder,
        signal: AbortSignal.any([limit, this.#end.signal]),
      });
      if (this.#end.signal.aborted) return;
      if (limit.aborted) throw new Error("It took longer than a minute.");
      if (code !== 0)
        throw new Error(endedWith(code, err.trim().slice(0, 300)));
      const text = out.trim();
      if (text.length > WIDGET_DATA_MOST)
        throw new Error("It wrote more than 100 KB.");
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {
        // Plain text is data too.
      }
      this.#tell(`${OWN_WIDGET}${name}`, data);
    } catch (error) {
      problem = `Its command failed: ${error instanceof Error ? error.message : String(error)}`;
    }
    this.#options.record?.again({
      kind: "ran",
      who: `Widget ${name}`,
      text: refresh.command,
      outcome: problem === undefined ? "done" : "failed",
      subject: `widget:${name}`,
    });
    if (problem === this.#failed.get(name)) return;
    if (problem === undefined) this.#failed.delete(name);
    else this.#failed.set(name, problem);
    await this.read();
  }
}
