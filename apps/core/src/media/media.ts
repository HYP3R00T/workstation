// The engines the owner has for sound, which one is used, and the way to it for agents, studios and the message box. Kept
// in `core/media.json` on this computer with their keys, which never come back out. docs/designs/media.md.
import { readFile } from "node:fs/promises";
import type {
  MediaEngine,
  MediaInfo,
  MediaJob,
  SaveEngine,
} from "@workstation/protocol";
import { messageOf } from "../shared/errors.ts";
import { given } from "../shared/given.ts";
import { WorkspaceError } from "../shared/workspace-error.ts";
import { writePrivateFile } from "../storage/home.ts";
import { ELEVENLABS_HEARS, elevenLabsHears } from "./elevenlabs.ts";
import { type Engine, type Heard, type Sound, wavSeconds } from "./engine.ts";
import { programHears } from "./program.ts";
import { apiAddress, serverHears } from "./server.ts";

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
  /** Counts what a use cost. */
  spent: (dollars: number) => void;
};

/** An hour of sound takes a slow computer long. */
const HEAR_MS = 60 * 60_000;
const NONE_HEARS =
  "Nothing here turns speech into text yet: the person adds an engine in Preferences, Sound";

const isHere = (address: string): boolean =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(address).hostname);

function engineOf({ id, name, kind, address, key, hears }: Kept): Engine {
  const engine: Engine = { id, name };
  if (hears === undefined) return engine;
  const { model, command, price } = hears;
  const run =
    kind === "program"
      ? programHears(command ?? "")
      : kind === "server"
        ? serverHears({ address: address ?? "", key, model })
        : elevenLabsHears(key ?? "", model ?? ELEVENLABS_HEARS.model);
  engine.hears = {
    run,
    price:
      price ?? (kind === "elevenlabs" ? ELEVENLABS_HEARS.price : undefined),
    free: kind === "program" || (kind === "server" && isHere(address ?? "")),
  };
  return engine;
}

/** Why an engine cannot be as it is given, or undefined. */
function problemOf({ kind, address, key, hears }: Kept): string | undefined {
  if (kind === "server" && address === undefined)
    return "It needs its address.";
  if (kind === "elevenlabs" && key === undefined) return "It needs a key.";
  if (hears === undefined) return "Say what it does.";
  if (kind === "program" && !hears.command) return "It needs its command.";
  return undefined;
}

export class Media {
  readonly #options: Options;
  #file: FileShape;

  private constructor(options: Options, file: FileShape) {
    this.#options = options;
    this.#file = file;
  }

  static async open(options: Options): Promise<Media> {
    const file = await readFile(options.path, "utf8")
      .then((text) => JSON.parse(text) as Partial<FileShape>)
      .catch((error: NodeJS.ErrnoException): Partial<FileShape> => {
        if (error.code === "ENOENT") return {};
        throw error;
      });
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
    return { engines, using: given({ hears: this.#chosen("hears")?.id }) };
  }

  async save(id: string, { key, address, ...rest }: SaveEngine): Promise<void> {
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id))
      throw new WorkspaceError(400, "Its id is lowercase letters and digits.");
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

  /** Why nothing can be heard now, or undefined. */
  missing(job: MediaJob): string | undefined {
    return this.#chosen(job) === undefined ? NONE_HEARS : undefined;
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
      throw new WorkspaceError(409, `${NONE_HEARS}.`);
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
    this.#options.spent(cost);
    return { ...heard, by: engine.name, cost };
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
    return this.#file.engines.map(engineOf);
  }

  /** The one picked for a job, else the first that does it. */
  #chosen(job: MediaJob): Engine | undefined {
    const able = this.#engines().filter((one) => one[job] !== undefined);
    return able.find((one) => one.id === this.#file.using[job]) ?? able[0];
  }

  #save(): Promise<void> {
    return writePrivateFile(
      this.#options.path,
      `${JSON.stringify(this.#file, null, 2)}\n`,
    );
  }
}

function why(error: unknown): string {
  const { cause } = error as { cause?: { code?: string } };
  return cause?.code === "ECONNREFUSED"
    ? "nothing answers at its address."
    : messageOf(error);
}
