// This machine's preferences (settings of place `machine`: providers' models, the log level and so on), kept by
// Core in the owner's folder, `settings/preferences.json`, so they travel with it. Settings marked `local` (where that
// folder is, which editor opens files) belong to this computer and are kept apart, in the machine folder's
// `core/preferences.json`; the two read as one. Every write names the revision it was based on; a write based on an older one
// is refused, so two browsers cannot silently overwrite each other's changes.
//
// Client settings (theme, key rules, how the message box sends) live in each client and are refused here.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Preferences, PreferencesPatch } from "@workstation/protocol";
import {
  SETTINGS,
  settingDefinition,
  validSettingValue,
} from "@workstation/protocol/settings";
import { RequestError } from "../shared/errors.ts";
import { writePrivateFile } from "../storage/home.ts";

export class PreferencesError extends RequestError {
  /** The current preferences, sent back with a 409 so the client can redo its change. */
  readonly current: Preferences | undefined;
  constructor(status: number, message: string, current?: Preferences) {
    super(status, message);
    this.current = current;
  }
}

type Unread = {
  shared: Record<string, unknown>;
  local: Record<string, unknown>;
};
type Stored = {
  values: Record<string, unknown>;
};

function revisionOf(stored: Stored): string {
  return createHash("sha256")
    .update(JSON.stringify(stored.values))
    .digest("hex")
    .slice(0, 16);
}

/** The machine settings that are set in `values` and still valid. What else is there goes to `unread`. */
function machineValues(
  values: unknown,
  unread: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof values !== "object" || values === null) return out;
  for (const [stored, value] of Object.entries(values)) {
    // A setting that got a new name keeps its value.
    const setting =
      settingDefinition(stored) ??
      SETTINGS.find((item) => "was" in item && item.was === stored);
    const key = setting?.key ?? stored;
    if (
      setting !== undefined &&
      setting.place === "machine" &&
      validSettingValue(setting, value)
    ) {
      out[key] = value;
    } else unread[stored] = value;
  }
  return out;
}

function isLocal(key: string): boolean {
  return settingDefinition(key)?.local === true;
}

async function readIfThere(path: string): Promise<string | undefined> {
  return readFile(path, "utf8").catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  });
}

export class PreferencesStore {
  readonly #path: string;
  readonly #localPath: string | undefined;
  #stored: Stored;
  /** Settings of a newer version, in each file: kept as they are, for when it is back. */
  readonly #unread: Unread;
  readonly #listeners = new Set<(preferences: Preferences) => void>();
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(
    path: string,
    localPath: string | undefined,
    stored: Stored,
    unread: Unread,
  ) {
    this.#path = path;
    this.#localPath = localPath;
    this.#stored = stored;
    this.#unread = unread;
  }

  /** `localPath`, when given, keeps the `local` settings apart from the rest. */
  static async open(
    path: string,
    localPath?: string,
  ): Promise<PreferencesStore> {
    const text = await readIfThere(path);
    const stored: Stored = { values: {} };
    const unread: Unread = { shared: {}, local: {} };
    if (text !== undefined) {
      // Use only settings that still exist and still validate, so an old file never breaks Core.
      stored.values = machineValues(
        (JSON.parse(text) as { values?: unknown }).values,
        unread.shared,
      );
    }
    if (localPath !== undefined) {
      const local = await readIfThere(localPath);
      const values =
        local === undefined
          ? {}
          : machineValues(
              (JSON.parse(local) as { values?: unknown }).values,
              unread.local,
            );
      // Each kind is read from its own file only.
      for (const key of Object.keys(stored.values))
        if (isLocal(key)) delete stored.values[key];
      for (const [key, value] of Object.entries(values))
        if (isLocal(key)) stored.values[key] = value;
    }
    return new PreferencesStore(path, localPath, stored, unread);
  }

  get(): Preferences {
    return {
      revision: revisionOf(this.#stored),
      values: structuredClone(this.#stored.values),
    };
  }

  /** A setting's value, or its default. */
  value(key: string): unknown {
    return key in this.#stored.values
      ? this.#stored.values[key]
      : settingDefinition(key)?.default;
  }

  subscribe(listener: (preferences: Preferences) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  patch(patch: PreferencesPatch): Promise<Preferences> {
    const run = this.#queue.then(() => this.#apply(patch));
    this.#queue = run.catch(() => {});
    return run;
  }

  /** Takes one `local` setting from its file, where the command changed it. */
  reread(key: string): Promise<void> {
    const run = this.#queue.then(async () => {
      const text =
        this.#localPath === undefined || !isLocal(key)
          ? undefined
          : await readIfThere(this.#localPath);
      if (text === undefined) return;
      const { values } = JSON.parse(text) as { values?: unknown };
      const read = machineValues(values, {});
      if (!(key in read)) return;
      this.#stored = {
        ...this.#stored,
        values: { ...this.#stored.values, [key]: read[key] },
      };
      const current = this.get();
      for (const listener of this.#listeners) listener(current);
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  async #apply(patch: PreferencesPatch): Promise<Preferences> {
    if (patch.revision !== revisionOf(this.#stored)) {
      throw new PreferencesError(
        409,
        "The preferences changed since they were loaded.",
        this.get(),
      );
    }
    const next: Stored = {
      ...this.#stored,
      values: { ...this.#stored.values },
    };
    for (const [key, value] of Object.entries(patch.set ?? {})) {
      const setting = settingDefinition(key);
      if (setting === undefined) {
        throw new PreferencesError(400, `There is no setting ${key}.`);
      }
      if (setting.place !== "machine") {
        throw new PreferencesError(
          400,
          `${setting.title} is kept by each browser, not by Core.`,
        );
      }
      delete this.#unread.shared[key];
      delete this.#unread.local[key];
      if (value === null) {
        delete next.values[key];
        continue;
      }
      if (!validSettingValue(setting, value)) {
        throw new PreferencesError(
          400,
          `That is not a valid value for ${setting.title}.`,
        );
      }
      next.values[key] = value;
    }
    this.#stored = next;
    if (this.#localPath === undefined) {
      await writePrivateFile(
        this.#path,
        `${JSON.stringify({ ...next, values: { ...this.#unread.shared, ...next.values } }, null, 2)}\n`,
      );
    } else {
      const shared: Stored = { ...next, values: { ...this.#unread.shared } };
      const local: Record<string, unknown> = { ...this.#unread.local };
      for (const [key, value] of Object.entries(next.values))
        if (isLocal(key)) local[key] = value;
        else shared.values[key] = value;
      await writePrivateFile(
        this.#path,
        `${JSON.stringify(shared, null, 2)}\n`,
      );
      await writePrivateFile(
        this.#localPath,
        `${JSON.stringify({ values: local }, null, 2)}\n`,
      );
    }
    const current = this.get();
    for (const listener of this.#listeners) listener(current);
    return current;
  }
}
