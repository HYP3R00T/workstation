// Every preference, declared once. Core validates writes against these declarations and the web app draws the
// Preferences page from them. This file has no dependencies beyond ./themes.ts, so the web app can import it
// without Zod.
import { checkTheme, validAccent } from "./themes.ts";

/**
 * The Preferences categories, in order. `client` ones are about this client (a browser, later the desktop app)
 * and stay in it; `machine` ones are about one machine's Core and are stored there, so each machine has its own.
 */
export const PREFERENCE_TABS = [
  { id: "appearance", title: "Appearance", place: "client" },
  { id: "keyboard", title: "Keyboard", place: "client" },
  { id: "chat", title: "Chat", place: "client" },
  /** Shown under the coordinator's own name. */
  { id: "coordinator", title: "Coordinator", place: "machine" },
  { id: "providers", title: "Agents & Providers", place: "machine" },
  { id: "account", title: "Signed-in browsers", place: "machine" },
  { id: "advanced", title: "Advanced", place: "machine" },
] as const;
export type PreferenceTab = (typeof PREFERENCE_TABS)[number]["id"];

/**
 * Where a setting lives. `client` settings are about one client (a browser, later the desktop app): they stay in
 * it and never reach Core, so two browsers can look different. `machine` settings are about one machine's Core:
 * that Core keeps them, with revision checks, and each machine has its own. Narrower scopes (a studio, a
 * conversation) are planned within each.
 */
export type SettingPlace = "client" | "machine";

type Base = {
  key: string;
  tab: PreferenceTab;
  title: string;
  description: string;
  place: SettingPlace;
  /** Drawn by its own tab rather than as a plain row. */
  custom?: boolean;
};

export type SettingDefinition =
  | (Base & { type: "boolean"; default: boolean })
  | (Base & {
      type: "enum";
      default: string;
      options: readonly { value: string; label: string }[];
    })
  | (Base & { type: "stringList"; default: readonly string[] })
  | (Base & { type: "string"; default: string; maxLength: number })
  /** "theme", an accent from ACCENTS or "#rrggbb"; checked with validAccent from ./themes.ts. */
  | (Base & { type: "accent"; default: "theme" })
  /** Custom themes; checked with checkTheme from ./themes.ts. */
  | (Base & { type: "themes"; default: readonly [] });

export const SETTINGS = [
  {
    key: "appearance.theme",
    tab: "appearance",
    title: "Light or dark",
    description:
      "Always light, always dark, or the same as your system, each with its own theme.",
    place: "client",
    type: "enum",
    default: "system",
    options: [
      { value: "system", label: "Same as the system" },
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
    custom: true,
  },
  {
    key: "appearance.lightTheme",
    tab: "appearance",
    title: "Light theme",
    description: "The theme used when the window is light.",
    place: "client",
    type: "string",
    default: "workstation-light",
    maxLength: 100,
    custom: true,
  },
  {
    key: "appearance.darkTheme",
    tab: "appearance",
    title: "Dark theme",
    description: "The theme used when the window is dark.",
    place: "client",
    type: "string",
    default: "workstation-dark",
    maxLength: 100,
    custom: true,
  },
  {
    key: "appearance.accent",
    tab: "appearance",
    title: "Accent colour",
    description:
      "The colour of buttons, selections and focus rings, on every theme.",
    place: "client",
    type: "accent",
    default: "theme",
    custom: true,
  },
  {
    key: "appearance.customThemes",
    tab: "appearance",
    title: "Your themes",
    description: "Themes you made, duplicated or imported.",
    place: "client",
    type: "themes",
    default: [],
    custom: true,
  },
  {
    key: "chat.sendOnEnter",
    tab: "chat",
    title: "Send with Enter",
    description: "Shift+Enter adds a line. Off: Mod+Enter sends.",
    place: "client",
    type: "boolean",
    default: true,
  },
  {
    key: "chat.titleModel",
    tab: "providers",
    title: "Conversation titles",
    description:
      "Empty: a conversation is named after the start of its first message. Otherwise a provider/model, asked once, after the first message, for a short title.",
    place: "machine",
    type: "string",
    default: "",
    maxLength: 300,
    custom: true,
  },
  {
    key: "models.enabled",
    tab: "providers",
    title: "Models in the model picker",
    description:
      "The models the model picker offers, as provider/model, in the order it lists them. Connecting a provider adds none of them.",
    place: "machine",
    type: "stringList",
    default: [],
    custom: true,
  },
  {
    key: "logging.level",
    tab: "advanced",
    title: "Log level",
    description: "Core's log, in ~/.workstation/logs.",
    place: "machine",
    type: "enum",
    default: "info",
    options: [
      { value: "error", label: "Error" },
      { value: "warn", label: "Warning" },
      { value: "info", label: "Info" },
      { value: "debug", label: "Debug" },
    ],
  },
] as const satisfies readonly SettingDefinition[];

export type SettingKey = (typeof SETTINGS)[number]["key"];

export function settingDefinition(key: string): SettingDefinition | undefined {
  return (SETTINGS as readonly SettingDefinition[]).find(
    (setting) => setting.key === key,
  );
}

/** A setting's value, or its default when it is not set. */
export function settingValue(
  values: Readonly<Record<string, unknown>>,
  key: SettingKey,
): unknown {
  return key in values ? values[key] : settingDefinition(key)?.default;
}

/** The settings that live in one place. */
export function settingsIn(place: SettingPlace): SettingDefinition[] {
  return (SETTINGS as readonly SettingDefinition[]).filter(
    (setting) => setting.place === place,
  );
}

/** Whether a value is valid for a setting. Core checks writes with it; clients check what they read back. */
export function validSettingValue(
  setting: SettingDefinition,
  value: unknown,
): boolean {
  switch (setting.type) {
    case "boolean":
      return typeof value === "boolean";
    case "enum":
      return setting.options.some((option) => option.value === value);
    case "stringList":
      return (
        Array.isArray(value) &&
        value.length <= 2000 &&
        value.every(
          (item) =>
            typeof item === "string" && item.length > 0 && item.length <= 300,
        )
      );
    case "string":
      return (
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= setting.maxLength
      );
    case "accent":
      return validAccent(value);
    case "themes": {
      if (!Array.isArray(value) || value.length > 100) return false;
      const ids = new Set<string>();
      for (const theme of value) {
        if (typeof checkTheme(theme) !== "object") return false;
        ids.add((theme as { id: string }).id);
      }
      return ids.size === value.length;
    }
  }
}
