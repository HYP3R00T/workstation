// The engines the owner has for sound and video, which one is used, and the way to it for agents, studios and the message
// box. Kept
// in `core/media.json` on this computer with their keys, which never come back out. docs/develop/media.md.
import type {
  MediaEngine,
  MediaInfo,
  MediaJob,
  SaveEngine,
} from "@workstation/protocol";
import { messageOf } from "../../base/shared/errors.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asObject, readOrStop } from "../../base/storage/json-file.ts";
import type { Usage } from "../engine/ai.ts";
import {
  ELEVENLABS_HEARS,
  ELEVENLABS_SPEAKS,
  elevenLabsHears,
  elevenLabsMost,
  elevenLabsSpeaks,
} from "./elevenlabs.ts";
import {
  type Engine,
  type Film,
  type Filming,
  type Heard,
  inParts,
  joined,
  type Sound,
  wavSeconds,
} from "./engine.ts";
import { programHears, programSpeaks } from "./program.ts";
import {
  apiAddress,
  SERVER_MOST,
  serverHears,
  serverSpeaks,
} from "./server.ts";
import { BUILT_IN, type Speech } from "./speech.ts";

type Kept = Omit<MediaEngine, "key" | "kind"> & {
  kind: SaveEngine["kind"];
  key?: string;
};
type FileShape = {
  version: 1;
  engines: Kept[];
  using: Partial<Record<MediaJob, string>>;
};

/** Who asks: a conversation, a studio, or the owner themself. */
export type By = { conversation: number } | { studio: string } | undefined;

type Options = {
  path: string;
  /** Why it may not be used now: a spending limit was reached. */
  refusal: (
    model: { provider: string; id: string; cost?: { input: number } },
    by: By,
  ) => Promise<string | undefined>;
  /** Workstation's own speech to text. */
  speech?: Speech;
  /** Counts what a use cost. */
  spent: (dollars: number, by: By) => void;
};

/** An hour of sound takes a slow computer long. */
const HEAR_MS = 60 * 60_000;
const SPEAK_MS = 30 * 60_000;
const NONE: Record<MediaJob, string> = {
  hears:
    "Needs the speech model or another engine, added in Preferences, Models & providers",
  speaks: "Needs an engine for it, added in Preferences, Models & providers",
  films:
    "Needs an add-on that makes videos, picked in Preferences, Models & providers",
};

const isHere = (address: string): boolean =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(address).hostname);

function engineOf({
  id,
  name,
  kind,
  address = "",
  key,
  hears,
  speaks,
}: Kept): Engine {
  const engine: Engine = { id, name };
  const free = kind === "program" || (kind === "server" && isHere(address));
  const labs = kind === "elevenlabs";
  if (hears !== undefined) {
    const { model, command = "", price } = hears;
    engine.hears = {
      free,
      price: price ?? (labs ? ELEVENLABS_HEARS.price : undefined),
      run: labs
        ? elevenLabsHears(key ?? "", model ?? ELEVENLABS_HEARS.model)
        : kind === "program"
          ? programHears(command)
          : serverHears({ address, key, model }),
    };
  }
  if (speaks !== undefined) {
    const { model, command = "", price } = speaks;
    engine.speaks = {
      free,
      price: price ?? (labs ? ELEVENLABS_SPEAKS.price : undefined),
      ...(labs
        ? { most: elevenLabsMost(model ?? ELEVENLABS_SPEAKS.model) }
        : kind === "server"
          ? { most: SERVER_MOST }
          : {}),
      run: labs
        ? elevenLabsSpeaks(key ?? "", model ?? ELEVENLABS_SPEAKS.model)
        : kind === "program"
          ? programSpeaks(command)
          : serverSpeaks({ address, key, model }),
    };
  }
  return engine;
}

/** Why an engine cannot be as it is given, or undefined. */
function problemOf({
  kind,
  address,
  key,
  hears,
  speaks,
}: Kept): string | undefined {
  if (kind === "server" && address === undefined)
    return "It needs its address.";
  if (kind === "elevenlabs" && key === undefined) return "It needs a key.";
  if (hears === undefined && speaks === undefined) return "Say what it does.";
  if (
    kind === "program" &&
    [hears, speaks].some((use) => use !== undefined && !use.command)
  )
    return "It needs its command.";
  if (kind === "elevenlabs" && speaks !== undefined && !speaks.voice)
    return "It needs the ID of a voice.";
  return undefined;
}

export class Media {
  readonly #options: Options;
  #file: FileShape;
  /** What the studios that are on bring, by studio. */
  readonly #brought = new Map<string, readonly Engine[]>();

  private constructor(options: Options, file: FileShape) {
    this.#options = options;
    this.#file = file;
  }

  static async open(options: Options): Promise<Media> {
    // It holds keys.
    const file = readOrStop(options.path, asObject<FileShape>) ?? {};
    return new Media(options, {
      version: 1,
      engines: file.engines ?? [],
      using: file.using ?? {},
    });
  }

  info(): MediaInfo {
    const engines = this.#file.engines.map(
      ({ key, ...engine }): MediaEngine => ({
        ...engine,
        key: key !== undefined,
      }),
    );
    for (const engine of [...this.#brought.values()].flat())
      engines.push({
        id: engine.id,
        name: engine.name,
        kind: "studio",
        key: false,
        ...given({
          studio: engine.studio,
          hears: usedAs(engine.hears),
          speaks: usedAs(engine.speaks),
          films: usedAs(engine.films),
        }),
      });
    const own = this.#options.speech?.engine();
    if (own !== undefined)
      engines.push({
        id: own.id,
        name: own.name,
        kind: "built-in",
        key: false,
        hears: {},
      });
    return {
      engines,
      ...given({ builtIn: this.#options.speech?.state() }),
      using: given({
        films: this.#chosen("films")?.id,
        hears: this.#chosen("hears")?.id,
        speaks: this.#chosen("speaks")?.id,
      }),
    };
  }

  async save(id: string, { key, address, ...rest }: SaveEngine): Promise<void> {
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id))
      throw new WorkspaceError(400, "Its id is lowercase letters and digits.");
    if (id === BUILT_IN)
      throw new WorkspaceError(400, "That id is Workstation's own.");
    const old = this.#file.engines.find((engine) => engine.id === id);
    const at = address === undefined ? undefined : apiAddress(address);
    // A key is for where it was given: another address does not get it.
    const same =
      old?.kind === rest.kind &&
      (at === undefined ||
        old.address === undefined ||
        new URL(old.address).origin === new URL(at).origin);
    const next: Kept = {
      id,
      ...rest,
      ...given({
        address: at,
        key:
          key === undefined || key === "" ? (same ? old?.key : undefined) : key,
      }),
    };
    const problem = problemOf(next);
    if (problem !== undefined) throw new WorkspaceError(400, problem);
    this.#file.engines =
      old === undefined
        ? [...this.#file.engines, next]
        : this.#file.engines.map((engine) => (engine === old ? next : engine));
    await this.#save();
  }

  async remove(id: string): Promise<void> {
    this.#file.engines = this.#file.engines.filter((one) => one.id !== id);
    await this.#save();
  }

  async use(job: MediaJob, id: string): Promise<void> {
    if (this.#engines().find((one) => one.id === id)?.[job] === undefined)
      throw new WorkspaceError(404, `${id} cannot do that.`);
    this.#file.using[job] = id;
    await this.#save();
  }

  /** Gets the model for the built-in speech to text, or takes it away. */
  async setBuiltIn(on: boolean): Promise<void> {
    const { speech } = this.#options;
    if (speech?.state() === undefined)
      throw new WorkspaceError(409, "It does not run on this computer.");
    await speech.set(on);
  }

  /** Tries the built-in speech to text without anyone speaking. */
  async testBuiltIn(signal: AbortSignal): Promise<void> {
    const { speech } = this.#options;
    if (speech?.engine() === undefined)
      throw new WorkspaceError(409, "The speech model is not there.");
    await speech.test(signal).catch((error: unknown) => {
      throw new WorkspaceError(502, `The test failed: ${why(error)}`);
    });
  }

  /** What a studio brings, in place of what it brought before; nothing once it is off. */
  bring(studio: string, engines: readonly Engine[]): void {
    if (engines.length === 0) this.#brought.delete(studio);
    else this.#brought.set(studio, engines);
  }

  /** One that is gone is picked for nothing any more. */
  async forget(studio: string): Promise<void> {
    this.bring(studio, []);
    for (const job of Object.keys(this.#file.using) as MediaJob[])
      if (this.#file.using[job]?.startsWith(`${studio}/`))
        delete this.#file.using[job];
    await this.#save();
  }

  /** Why nothing here does this job, or undefined. */
  missing(job: MediaJob): string | undefined {
    return this.#chosen(job) === undefined ? NONE[job] : undefined;
  }

  /** What was said in `sound`; `by` names the engine that heard it. */
  async hear(
    sound: Sound,
    {
      language,
      signal,
      by,
    }: {
      language?: string | undefined;
      signal?: AbortSignal | undefined;
      by: By;
    },
  ): Promise<Heard & { by: string; cost: number }> {
    const engine = this.#chosen("hears");
    const hears = engine?.hears;
    if (engine === undefined || hears === undefined)
      throw new WorkspaceError(409, `${NONE.hears}.`);
    await this.#mayCost(engine.id, hears, by);
    const end = AbortSignal.timeout(HEAR_MS);
    const heard = await hears
      .run(sound, {
        language,
        signal: signal === undefined ? end : AbortSignal.any([signal, end]),
      })
      .catch((error: unknown) => {
        signal?.throwIfAborted();
        throw new WorkspaceError(502, `${engine.name}: ${why(error)}`);
      });
    const seconds = heard.seconds ?? wavSeconds(sound) ?? 0;
    const cost = heard.cost ?? ((hears.price ?? 0) * seconds) / 3600;
    this.#options.spent(cost, by);
    return { ...heard, by: engine.name, cost };
  }

  /** Reads `text` aloud, in parts where the engine takes less at once. */
  async speak(
    text: string,
    {
      voice,
      signal,
      by,
    }: { voice?: string | undefined; signal?: AbortSignal | undefined; by: By },
  ): Promise<Sound & { by: string; cost: number }> {
    const engine = this.#chosen("speaks");
    const speaks = engine?.speaks;
    if (engine === undefined || speaks === undefined)
      throw new WorkspaceError(409, `${NONE.speaks}.`);
    await this.#mayCost(engine.id, speaks, by);
    const end = AbortSignal.timeout(SPEAK_MS);
    const said: Sound[] = [];
    let cost = 0;
    try {
      for (const part of inParts(text, speaks.most ?? text.length)) {
        const sound = await speaks.run(part, {
          voice:
            voice ??
            this.#file.engines.find(({ id }) => id === engine.id)?.speaks
              ?.voice,
          signal: signal === undefined ? end : AbortSignal.any([signal, end]),
        });
        cost += sound.cost ?? ((speaks.price ?? 0) * part.length) / 1_000_000;
        said.push(sound);
      }
      return { ...joined(said), by: engine.name, cost };
    } catch (error) {
      signal?.throwIfAborted();
      throw new WorkspaceError(502, `${engine.name}: ${why(error)}`);
    } finally {
      // The parts it read before it failed were paid.
      this.#options.spent(cost, by);
    }
  }

  /** Which engine would make this video, and what it would cost; the owner is asked with it before `startFilm`. */
  async quote(
    film: Film,
    by: By,
  ): Promise<{ engine: string; name: string; price?: number }> {
    const engine = this.#chosen("films");
    const films = engine?.films;
    if (engine === undefined || films === undefined)
      throw new WorkspaceError(409, `${NONE.films}.`);
    const price = films.free
      ? 0
      : await films.price(film).catch(failed(engine));
    await this.#mayCost(engine.id, { free: films.free, price }, by);
    return { engine: engine.id, name: engine.name, ...given({ price }) };
  }

  /** Starts it with the engine that was quoted; the answer is that engine's name for the job. */
  startFilm(engine: string, film: Film, key: string): Promise<string> {
    const { of, films } = this.#filmer(engine);
    return films.start(film, key).catch(failed(of));
  }

  async lookFilm(engine: string, job: string): Promise<Filming> {
    const { of, films } = this.#filmer(engine);
    return films.look(job).catch(failed(of));
  }

  /** Stops a video that is being made; false when it may be paid all the same. */
  async stopFilm(engine: string, job: string): Promise<boolean> {
    const { films } = this.#filmer(engine);
    return (await films.stop?.(job)) === true;
  }

  /** Counts what a video cost, once it is known. */
  filmPaid(dollars: number, by: By): void {
    this.#options.spent(dollars, by);
  }

  #filmer(id: string) {
    const of = this.#engines().find((one) => one.id === id);
    if (of?.films === undefined)
      throw new WorkspaceError(409, "What made this video is off now.");
    return { of, films: of.films };
  }

  async #mayCost(
    id: string,
    { free, price }: { free: boolean; price?: number | undefined },
    by: By,
  ): Promise<void> {
    if (free || price === 0) return;
    // A price nobody gave still counts as one: the limits hold it back too.
    const refusal = await this.#options.refusal({ provider: "media", id }, by);
    if (refusal !== undefined) throw new WorkspaceError(409, refusal);
  }

  #engines(): Engine[] {
    const own = this.#options.speech?.engine();
    return [
      ...this.#file.engines.map(engineOf),
      ...(own === undefined ? [] : [own]),
      ...[...this.#brought.values()].flat(),
    ];
  }

  /** The one picked for a job, else the first of the owner's own that does it: an add-on's is only used once picked. */
  #chosen(job: MediaJob): Engine | undefined {
    const able = this.#engines().filter((one) => one[job] !== undefined);
    return (
      able.find((one) => one.id === this.#file.using[job]) ??
      able.find((one) => one.studio === undefined)
    );
  }

  #save(): Promise<void> {
    return writePrivateFile(
      this.#options.path,
      `${JSON.stringify(this.#file, null, 2)}\n`,
    );
  }
}

/** What the page shows of a job an add-on's engine does. */
const usedAs = (use: { price?: unknown } | undefined): MediaEngine["hears"] =>
  use === undefined
    ? undefined
    : typeof use.price === "number"
      ? { price: use.price }
      : {};

const failed =
  ({ name }: Engine) =>
  (error: unknown): never => {
    throw new WorkspaceError(502, `${name}: ${why(error)}`);
  };

function why(error: unknown): string {
  const { cause } = error as { cause?: { code?: string } };
  return cause?.code === "ECONNREFUSED"
    ? "nothing answers at its address."
    : messageOf(error);
}

/** A cost as usage is counted, for what takes no tokens. */
export const costOnly = (total: number): Usage => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: total, output: 0, cacheRead: 0, cacheWrite: 0, total },
});

/** Counts what a use cost: toward the limits always, and in Usage unless a tool's result does that itself. */
export const countsTo =
  (
    spending: { add(dollars: number): void },
    usage: {
      record(
        purpose: "media" | { studio: string },
        usage: Usage,
      ): Promise<void>;
    },
  ): Options["spent"] =>
  (dollars, by) => {
    spending.add(dollars);
    if (by === undefined || "studio" in by)
      void usage.record(by ?? "media", costOnly(dollars));
  };
