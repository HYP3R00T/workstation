// This machine's preferences (settings of place `machine`: providers' models, the log level and so on), kept by
// Core in the owner's folder, `settings/preferences.json`, so they travel with it. Settings marked `local` (where that
// folder is, which editor opens files) belong to this computer and are kept apart, in the machine folder's
// `core/preferences.json`; the two read as one. Every write names the revision it was based on; a write based on an older one
// is refused, so two browsers cannot silently overwrite each other's changes.
//
// Client settings (theme, key rules, how the message box sends) live in each client and are refused here. Until
// 2026-12-10 Core kept them too; what an older file holds of them is kept, read-only, as `earlierClient`, so a
// client with none of its own can start from them and nothing set earlier is lost.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  KeyRule,
  type Preferences,
  type PreferencesPatch,
} from "@workstation/protocol";
import {
  settingDefinition,
  validSettingValue,
} from "@workstation/protocol/settings";
import { z } from "zod";
import { RequestError } from "../errors.ts";
import { writePrivateFile } from "../storage/home.ts";

export class PreferencesError extends RequestError {
  /** The current preferences, sent back with a 409 so the client can redo its change. */
  readonly current: Preferences | undefined;
  constructor(status: number, message: string, current?: Preferences) {
    super(status, message);
    this.current = current;
  }
}

type EarlierClient = {
  values: Record<string, unknown>;
  keybindings: KeyRule[];
};

type Stored = {
  values: Record<string, unknown>;
  earlierClient?: EarlierClient;
};

const KeyRules = z.array(KeyRule).catch([]);

function revisionOf(stored: Stored): string {
  return createHash("sha256")
    .update(JSON.stringify(stored.values))
    .digest("hex")
    .slice(0, 16);
}

/** The settings of a place that are set in `values` and still valid. */
function validIn(
  place: "client" | "machine",
  values: unknown,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof values !== "object" || values === null) return out;
  for (const [key, value] of Object.entries(values)) {
    const setting = settingDefinition(key);
    if (
      setting !== undefined &&
      setting.place === place &&
      validSettingValue(setting, value)
    ) {
      out[key] = value;
    }
  }
  return out;
}

/** An older file's `models.favorites`, put first in `models.enabled`, which is now the picker's order. */
function foldFavorites(values: unknown): unknown {
  if (typeof values !== "object" || values === null) return values;
  const { "models.favorites": favorites, ...rest } = values as Record<
    string,
    unknown
  >;
  if (!Array.isArray(favorites)) return rest;
  const enabled = Array.isArray(rest["models.enabled"])
    ? (rest["models.enabled"] as unknown[])
    : [];
  return {
    ...rest,
    "models.enabled": [...new Set([...favorites, ...enabled])],
  };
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
  readonly #listeners = new Set<(preferences: Preferences) => void>();
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(
    path: string,
    localPath: string | undefined,
    stored: Stored,
  ) {
    this.#path = path;
    this.#localPath = localPath;
    this.#stored = stored;
  }

  /** `localPath`, when given, keeps the `local` settings apart from the rest. */
  static async open(
    path: string,
    localPath?: string,
  ): Promise<PreferencesStore> {
    const text = await readIfThere(path);
    const stored: Stored = { values: {} };
    if (text !== undefined) {
      const parsed = JSON.parse(text) as {
        values?: unknown;
        keybindings?: unknown;
        earlierClient?: { values?: unknown; keybindings?: unknown };
      };
      // Favorite models (until 2026-12-10) became the head of the ordered model list.
      const values = foldFavorites(parsed.values);
      // Keep only settings that still exist and still validate, so an old file never breaks Core.
      stored.values = validIn("machine", values);
      // Client settings from before they moved to the clients: from an older file's own lists, or kept earlier.
      const earlier = {
        values: {
          ...validIn("client", parsed.values),
          ...validIn("client", parsed.earlierClient?.values),
        },
        keybindings: [
          ...KeyRules.parse(parsed.keybindings ?? []),
          ...KeyRules.parse(parsed.earlierClient?.keybindings ?? []),
        ],
      };
      if (
        Object.keys(earlier.values).length > 0 ||
        earlier.keybindings.length > 0
      ) {
        stored.earlierClient = earlier;
      }
    }
    if (localPath !== undefined) {
      const local = await readIfThere(localPath);
      const values =
        local === undefined
          ? {}
          : validIn(
              "machine",
              (JSON.parse(local) as { values?: unknown }).values,
            );
      // Each kind is read from its own file only.
      for (const key of Object.keys(stored.values))
        if (isLocal(key)) delete stored.values[key];
      for (const [key, value] of Object.entries(values))
        if (isLocal(key)) stored.values[key] = value;
    }
    return new PreferencesStore(path, localPath, stored);
  }

  get(): Preferences {
    const preferences: Preferences = {
      revision: revisionOf(this.#stored),
      values: structuredClone(this.#stored.values),
    };
    if (this.#stored.earlierClient !== undefined) {
      preferences.earlierClient = structuredClone(this.#stored.earlierClient);
    }
    return preferences;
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
      await writePrivateFile(this.#path, `${JSON.stringify(next, null, 2)}\n`);
    } else {
      const shared: Stored = { ...next, values: {} };
      const local: Record<string, unknown> = {};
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
