// The hooks there are and which of them the owner said yes to. A hook runs only while its file, and the files its command
// names, are exactly what the owner agreed to on this computer: a cloned repository or an agent may bring a hook, and
// neither can start one. What each did last is kept beside the yeses.
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  HOOK_EVENTS,
  type HookInfo,
  HookName,
  type HookRun,
} from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { fingerprint } from "../../base/shared/fingerprint.ts";
import { projectPlaces } from "../../base/shared/places.ts";
import type { StudioRoots } from "../../base/shared/studio-roots.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asObject, readOrSetAside } from "../../base/storage/json-file.ts";
import type { RunRecord } from "../../base/storage/run-record.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { type Hook, parseHook } from "./file.ts";

/** Where a project's hooks come from. */
export type HookPlace = {
  /** `project:3`, or the folder itself outside every project. */
  key: string;
  name: string;
  folder: string;
};

export type FoundHook = {
  key: string;
  path: string;
  text: string;
  hash: string;
  /** The project or studio it came with. */
  project?: string;
  /** Where its command runs when it came with one: the folder that holds `.agents`, or the studio's. */
  base?: string;
  hook: Hook | { problem: string };
};

const FRESH_MS = 2_000;
const KEEP_RUNS = 500;
const RUNS_SHOWN = 10;

type Kept = { on: Record<string, string>; runs: HookRun[] };

type HookServiceOptions = {
  folder: string;
  /** Where the yeses and runs are kept; in memory only when left out. */
  file?: string | undefined;
  userHome?: string | undefined;
  /** What the studios that are on bring. */
  studios?: StudioRoots | undefined;
  log: Logger;
  /** Where what ran is written down. */
  record?: RunRecord | undefined;
};

export const hookName = (key: string): string =>
  key.slice(key.lastIndexOf("/") + 1);

/** The hook of each name that is nearest: a project's, then the owner's, then one a studio brings. */
export function nearestOf<T extends { key: string }>(
  hooks: readonly T[],
): Map<string, T> {
  const far = ({ key }: T) =>
    key.startsWith("studio:") ? 2 : key.startsWith("own/") ? 1 : 0;
  const nearest = new Map<string, T>();
  for (const hook of hooks) {
    const other = nearest.get(hookName(hook.key));
    if (other === undefined || far(hook) < far(other))
      nearest.set(hookName(hook.key), hook);
  }
  return nearest;
}

export class HookService {
  /** The owner's own hooks. */
  readonly folder: string;
  readonly #file: string | undefined;
  readonly #log: Logger;
  readonly #record: RunRecord | undefined;
  readonly #userHome: string;
  readonly #studios: StudioRoots | undefined;
  #kept: Kept = { on: {}, runs: [] };
  #saving: Promise<void> = Promise.resolve();
  readonly #scans = new Map<
    string,
    { at: number; found: Promise<FoundHook[]> }
  >();
  /** Hooks whose changed file was logged, so it is said once. */
  readonly #told = new Set<string>();

  private constructor(options: HookServiceOptions) {
    this.folder = options.folder;
    this.#file = options.file;
    this.#record = options.record;
    this.#userHome = options.userHome ?? homedir();
    this.#studios = options.studios;
    this.#log = options.log;
  }

  static async open(options: HookServiceOptions): Promise<HookService> {
    const service = new HookService(options);
    if (options.file !== undefined) {
      const kept = readOrSetAside(options.file, asObject<Kept>, options.log);
      service.#kept = { on: kept?.on ?? {}, runs: kept?.runs ?? [] };
    }
    return service;
  }

  /** The owner's hooks, those the studios bring, and those of `place`, in that order. */
  async scan(place?: HookPlace): Promise<FoundHook[]> {
    const own = (
      await Promise.all([
        this.#read(this.folder, "own"),
        ...(this.#studios?.list ?? []).flatMap(({ id, name, folder, hooks }) =>
          hooks === undefined
            ? []
            : [this.#read(hooks, `studio:${id}`, name, folder)],
        ),
      ])
    ).flat();
    if (place === undefined) return own;
    // One that a studio which is on brings everywhere is not read again in the studio's own project.
    const known = new Set(own.map((hook) => hook.path));
    const theirs = await Promise.all(
      (await projectPlaces("hooks", place.folder, this.#userHome)).map(
        async ({ path, base }) =>
          (await this.#read(path, place.key, place.name, base)).filter(
            (hook) => !known.has(hook.path),
          ),
      ),
    );
    const names = new Set<string>();
    // The nearest folder's hook of a name is the one.
    return [
      ...own,
      ...theirs.flat().filter(({ key }) => !names.has(key) && names.add(key)),
    ];
  }

  #read(
    folder: string,
    from: string,
    project?: string,
    base?: string,
  ): Promise<FoundHook[]> {
    const cacheKey = `${from}\n${folder}`;
    const cached = this.#scans.get(cacheKey);
    const now = Date.now();
    if (cached !== undefined && now - cached.at < FRESH_MS) return cached.found;
    if (this.#scans.size > 50) this.#scans.clear();
    const found = (async () => {
      const files = (await readdir(folder).catch(() => []))
        .filter((file) => file.endsWith(".md"))
        .sort();
      return Promise.all(
        files.map(async (file): Promise<FoundHook> => {
          const name = file.slice(0, -3);
          const path = join(folder, file);
          const text = await readOpen(path).catch(() => "");
          const hook = HookName.safeParse(name).success
            ? parseHook(name, text)
            : {
                problem:
                  "Its file name is lowercase letters, digits and -, then .md.",
              };
          return {
            key: `${from}/${name}`,
            path,
            text,
            hash: await fingerprint(
              text,
              "action" in hook && hook.action === "command"
                ? hook.body
                : undefined,
              base ?? folder,
            ),
            ...(project === undefined ? {} : { project }),
            ...(base === undefined ? {} : { base }),
            hook,
          };
        }),
      );
    })();
    this.#scans.set(cacheKey, { at: now, found });
    return found;
  }

  state({ key, hash }: Pick<FoundHook, "key" | "hash">): HookInfo["state"] {
    const agreed = this.#kept.on[key];
    if (agreed === undefined) return "off";
    if (agreed === hash) return "on";
    if (!this.#told.has(`${key}\n${hash}`)) {
      this.#told.add(`${key}\n${hash}`);
      this.#log.warn(`hook ${key} changed, so it is off until it is agreed to`);
    }
    return "changed";
  }

  info(found: FoundHook): HookInfo {
    const { hook } = found;
    return {
      key: found.key,
      name: hookName(found.key),
      description: "problem" in hook ? "" : hook.description,
      ...(found.project === undefined ? {} : { project: found.project }),
      path: found.path,
      text: found.text,
      hash: found.hash,
      ...("problem" in hook
        ? { problem: hook.problem }
        : { event: hook.event, when: whenOf(hook) }),
      state: this.state(found),
      runs: this.#kept.runs
        .filter((run) => run.hook === found.key)
        .slice(-RUNS_SHOWN)
        .reverse(),
    };
  }

  /** Switches a hook; on is the owner's yes to the content with this fingerprint, and nothing else. */
  async switch(found: FoundHook, on: boolean, hash: string): Promise<void> {
    if (on && found.hash !== hash)
      throw new WorkspaceError(
        409,
        "The hook changed meanwhile. Read it again, then switch it on.",
      );
    if (on && "problem" in found.hook)
      throw new WorkspaceError(400, found.hook.problem);
    const { [found.key]: _before, ...rest } = this.#kept.on;
    this.#kept.on = on ? { ...rest, [found.key]: hash } : rest;
    if (on ? _before !== hash : _before !== undefined)
      this.#record?.add({
        kind: on ? "yes" : "no",
        who: "You",
        text: `${on ? "Switched on" : "Switched off"} the hook ${hookName(found.key)}${on ? `\n${found.text}` : ""}`,
        subject: `hook:${found.key}`,
      });
    await this.#save();
  }

  /** The owner writes one of their own hooks: what they save is what they agree to, so one that is on stays on. */
  async save(name: string, text: string): Promise<void> {
    const key = `own/${name}`;
    const before = this.#kept.on[key];
    if (before !== undefined) delete this.#kept.on[key];
    try {
      await this.write(name, text);
    } catch (error) {
      if (before !== undefined) this.#kept.on[key] = before;
      throw error;
    }
    const saved = (await this.scan()).find((item) => item.key === key);
    if (before !== undefined && saved !== undefined)
      await this.switch(saved, true, saved.hash);
  }

  /** Deletes one of the owner's own hooks, and their yes to it. */
  async remove(found: FoundHook): Promise<void> {
    if (found.project !== undefined)
      throw new WorkspaceError(
        409,
        `It is part of ${found.project}: delete its file there.`,
      );
    await rm(found.path, { force: true });
    this.refresh();
    await this.switch(found, false, found.hash);
  }

  /** Writes a hook. One that is on is not replaced: switching it off is the owner's to decide. */
  async write(
    name: string,
    text: string,
    folder = this.folder,
    from = "own",
  ): Promise<void> {
    const hook = parseHook(name, text);
    if ("problem" in hook) throw new WorkspaceError(400, hook.problem);
    if (this.#kept.on[`${from}/${name}`] !== undefined)
      throw new WorkspaceError(
        409,
        `The hook ${name} is on. Switch it off first, or use another name.`,
      );
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, `${name}.md`), text);
    this.refresh();
  }

  record(run: Omit<HookRun, "id">): void {
    const id = (this.#kept.runs.at(-1)?.id ?? 0) + 1;
    this.#kept.runs = [...this.#kept.runs, { ...run, id }].slice(-KEEP_RUNS);
    if (run.effect === "failed")
      this.#log.warn(`hook ${run.hook} failed`, { error: run.text });
    this.#record?.again({
      kind: "ran",
      who: `Hook ${hookName(run.hook)}`,
      tool: run.event,
      text: run.text ?? "",
      outcome: run.effect === "failed" ? "failed" : "done",
      subject: `hook:${run.hook}`,
    });
    void this.#save();
  }

  refresh(): void {
    this.#scans.clear();
  }

  #save(): Promise<void> {
    const file = this.#file;
    if (file === undefined) return Promise.resolve();
    this.#saving = this.#saving
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        await writePrivateFile(file, `${JSON.stringify(this.#kept)}\n`);
      })
      .catch((error: unknown) =>
        this.#log.warn("could not save the hooks", { error }),
      );
    return this.#saving;
  }

  close(): Promise<void> {
    return this.#saving;
  }
}

/** When a hook runs, in words: "Before a tool: bash, write". */
function whenOf(hook: Hook): string {
  const { label } = HOOK_EVENTS[hook.event];
  return hook.tools.length === 0 ? label : `${label}: ${hook.tools.join(", ")}`;
}
