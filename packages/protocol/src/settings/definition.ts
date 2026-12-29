// What a setting says of itself: its page, where it is kept, how far it reaches and what it takes.
import type { PreferenceTab } from "./tabs.ts";

/**
 * Where a setting lives. `client` settings are about one client (a browser, later the desktop app): they stay in
 * it and never reach Core, so two browsers can look different. `machine` settings are about one machine's Core:
 * that Core keeps them, with revision checks, and each machine has its own. Narrower scopes (a studio, a
 * conversation) are planned within each.
 */
export type SettingPlace = "client" | "machine";

/**
 * How far a setting reaches, widest first (docs/develop/data-and-settings.md). Run, turn and tool-call settings are
 * rules declared at a wider level that apply at that moment, not stores of their own.
 */
export type SettingScope =
  | "storage"
  | "backend"
  | "project"
  | "conversation"
  | "run"
  | "turn"
  | "call";
export const SCOPE_TITLES: Record<SettingScope, string> = {
  storage: "Storage",
  backend: "Machine",
  project: "Project",
  conversation: "Conversation",
  run: "Each answer",
  turn: "Each request",
  call: "Each tool call",
};

/** When a change takes effect. */
export type SettingApplies = "live" | "next-request" | "restart" | "creation";

/** The programs agents can run on. */
export type RunsOn = "claude-code" | "pi";
/** The context limit Claude Code goes by itself, in tokens: only for showing where its default stands. */
export const CLAUDE_USUAL_CONTEXT = "400000";

type Base = {
  key: string;
  /** The name it had before: a value kept under that name still counts. */
  was?: string;
  tab: PreferenceTab;
  title: string;
  description: string;
  place: SettingPlace;
  /** The levels that may set it, and the moments it applies to; absent: the machine (or this client) alone. */
  scopes?: readonly SettingScope[];
  /** When a change takes effect; absent: at once. */
  applies?: SettingApplies;
  /** Drawn by its own tab rather than as a plain row. */
  custom?: boolean;
  /** Kept and read by Core, but not offered in Preferences or its search, such as a feature switched off for now. */
  hidden?: boolean;
  /**
   * It does something only while agents run on this program, so Preferences and its search leave it out on the other.
   * Its value stays. Absent: it counts on both.
   */
  runsOn?: RunsOn;
  /** Only the owner changes it, in Preferences: no agent may, whatever its Admin mode. */
  ownerOnly?: boolean;
  /**
   * A machine setting that belongs to this computer alone (a path, a program here): Core keeps it in the machine folder
   * (`~/.workstation`), never in the owner's own folder, so it does not travel when that folder is copied or cloned.
   */
  local?: boolean;
};

/** Blast-radius tiers for the global coordinator's admin mode, from least to most impact. */
export const ADMIN_MODES = [
  "off",
  "read",
  "organize",
  "settings",
  "full",
] as const;
export type AdminMode = (typeof ADMIN_MODES)[number];
/** The Admin mode a fresh install starts in: organize work, but leave settings and admin actions to the owner. */
export const DEFAULT_ADMIN_MODE = "organize" satisfies AdminMode;

export type SettingDefinition =
  | (Base & { type: "boolean"; default: boolean })
  | (Base & {
      type: "enum";
      default: string;
      options: readonly { value: string; label: string }[];
      /** The options are only suggestions: any whole number in this range is a value too. */
      range?: { min: number; max: number; unit: string };
    })
  | (Base & { type: "stringList"; default: readonly string[] })
  | (Base & { type: "string"; default: string; maxLength: number })
  /** "theme", an accent from ACCENTS or "#rrggbb"; checked with validAccent from ./themes.ts. */
  | (Base & { type: "accent"; default: "theme" })
  /** Custom themes; checked with checkTheme from ./themes.ts. */
  | (Base & { type: "themes"; default: readonly [] });

/** The value of `models.background` that keeps Core from asking any model on its own. */
export const BACKGROUND_OFF = "off";
