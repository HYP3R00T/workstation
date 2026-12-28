// A studio's settings: declared in its studio.json, set in Preferences, Studios & widgets. Plain values are kept with what else
// the owner set about studios; a secret is kept in the secret store under the studio, so no conversation's shell gets it
// and every tool result has it masked.
import type { StudioSettingInfo } from "@workstation/protocol";
import type { StudioManifest, StudioSetting } from "@workstation/studio-api";
import type { SecretStore } from "../../base/secrets/store.ts";
import { RequestError } from "../../base/shared/errors.ts";
import { given } from "../../base/shared/given.ts";
import type { StudioConfig } from "./config.ts";

export type SettingValue = string | number | boolean;

const scope = (id: string) => `studio:${id}`;

/** `apiKey` is kept as the secret `API_KEY`. */
const secretName = (key: string) =>
  key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();

const defaultOf = (setting: StudioSetting): SettingValue | undefined =>
  setting.type === "secret"
    ? undefined
    : (setting.default ?? (setting.type === "switch" ? false : undefined));

function fits(setting: StudioSetting, value: unknown): value is SettingValue {
  switch (setting.type) {
    case "switch":
      return typeof value === "boolean";
    case "number":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= (setting.min ?? -Infinity) &&
        value <= (setting.max ?? Infinity)
      );
    case "choice":
      return setting.options.some((option) => option.value === value);
    default:
      return typeof value === "string";
  }
}

export class StudioSettings {
  readonly #config: StudioConfig;
  readonly #secrets: SecretStore;

  constructor(config: StudioConfig, secrets: SecretStore) {
    this.#config = config;
    this.#secrets = secrets;
  }

  /** What the studio's own code reads, secrets included. */
  values({ id, settings = [] }: StudioManifest): Record<string, SettingValue> {
    const stored = this.#config.settings(id);
    const secrets = this.#secrets.values(scope(id));
    const mine = new Set(this.#secrets.list(scope(id)).map(({ name }) => name));
    return Object.fromEntries(
      settings.flatMap((setting) => {
        const name = secretName(setting.key);
        const value =
          setting.type === "secret"
            ? mine.has(name)
              ? secrets[name]
              : undefined
            : fits(setting, stored[setting.key])
              ? stored[setting.key]
              : defaultOf(setting);
        return value === undefined ? [] : [[setting.key, value]];
      }),
    );
  }

  /** What a studio starts with, whatever is kept under its id. */
  static fresh = {
    values: ({ settings = [] }: StudioManifest) =>
      Object.fromEntries(
        settings.flatMap((setting) => {
          const value = defaultOf(setting);
          return value === undefined ? [] : [[setting.key, value]];
        }),
      ),
  };

  /** What Preferences and agents see: a secret says only whether it is given. */
  shown(manifest: StudioManifest): StudioSettingInfo[] {
    const values = this.values(manifest);
    return (manifest.settings ?? []).map((setting) => ({
      key: setting.key,
      label: setting.label,
      type: setting.type,
      ...given({
        info: setting.info,
        options: setting.type === "choice" ? setting.options : undefined,
        min: setting.type === "number" ? setting.min : undefined,
        max: setting.type === "number" ? setting.max : undefined,
        value:
          setting.type === "secret"
            ? values[setting.key] !== undefined
            : values[setting.key],
      }),
    }));
  }

  /** Whether anything is kept under this id, whoever set it. */
  any(id: string): boolean {
    return (
      Object.keys(this.#config.settings(id)).length > 0 ||
      this.#secrets.list(scope(id)).length > 0
    );
  }

  /** Deletes all that is kept under this id, its keys too. */
  async clear(id: string): Promise<void> {
    await this.#config.setSettings(id, {});
    for (const { name } of this.#secrets.list(scope(id)))
      await this.#secrets.remove(name, scope(id));
  }

  /** Sets values by key; null goes back to the default, or takes a secret away. */
  async set(
    { id, settings = [] }: StudioManifest,
    change: Record<string, SettingValue | null>,
  ): Promise<void> {
    const plain = { ...this.#config.settings(id) };
    const found = Object.entries(change).map(([key, value]) => {
      const setting = settings.find((item) => item.key === key);
      if (setting === undefined)
        throw new RequestError(404, `There is no setting ${key}.`);
      if (value !== null && !fits(setting, value))
        throw new RequestError(400, `That does not fit ${setting.label}.`);
      return { setting, value };
    });
    for (const { setting, value } of found) {
      if (setting.type !== "secret") {
        if (value === null) delete plain[setting.key];
        else plain[setting.key] = value;
        continue;
      }
      const name = secretName(setting.key);
      if (value !== null && value !== "")
        await this.#secrets.set(name, String(value), scope(id));
      else if (this.#secrets.list(scope(id)).some((item) => item.name === name))
        await this.#secrets.remove(name, scope(id));
    }
    await this.#config.setSettings(id, plain);
  }
}
