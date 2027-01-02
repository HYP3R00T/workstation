// What Core gives the conversations when it opens them: where things are stored, the models, and the preferences they
// follow, read at every use so a change applies from the next answer.
import type { ModelRef } from "@workstation/protocol";
import type { AdminMode } from "@workstation/protocol/settings";
import type { Logger } from "../base/logging/logger.ts";
import type { SecretStore } from "../base/secrets/store.ts";
import type { StudioRoots } from "../base/shared/studio-roots.ts";
import type { ActivityLog } from "../base/storage/activity-log.ts";
import type { PlanWatch } from "../models/claude-code/accounts/plan-watch.ts";
import type { ClaudeCode } from "../models/claude-code/claude-code.ts";
import type { Models } from "../models/engine/ai.ts";
import type { BackgroundChoice } from "../models/providers/background.ts";
import type { ExtraModelChoice } from "../models/providers/extra-models.ts";
import type { Spending } from "../models/usage/spending.ts";
import type { ExtraSettings } from "./host/harness-settings.ts";
import type { WorkspaceState } from "./workspace/workspace.ts";

/** Run settings every conversation follows unless it sets its own: the machine's Preferences, read at each use. */
export type RunDefaults = {
  autoCompaction: boolean;
  /** Tool steps one answer may take; 0 is no limit. */
  maxTurns: number;
  /** Retries of a failed model request. */
  retries: number;
  /** Durable's compaction thresholds, in tokens; absent keeps Durable's own. */
  compaction?: {
    keepRecentTokens: number;
    backgroundTokens: number;
  };
  /**
   * The context limit in tokens (0: the model's whole window) and the share of it, in percent, at which older messages
   * are summarized. Each conversation's room for the answer is worked out from them and its model's window.
   */
  context?: { limit: number; summarizeAt: number };
  /** The context limit Claude Code is given, in tokens; absent, it goes by its own. */
  claudeLimit?: number | undefined;
};

export const DEFAULT_RUN: RunDefaults = {
  autoCompaction: true,
  maxTurns: 0,
  retries: 3,
};

/** How the children agents start share the machine; 0 is no limit. Read at each use. */
export type WorkerLimits = {
  /** How many answer at once; the rest wait their turn. */
  atOnce: number;
  /** How long one task may take, and how many tokens. */
  minutes: number;
  tokens: number;
};

export const NO_WORKER_LIMITS: WorkerLimits = {
  atOnce: 0,
  minutes: 0,
  tokens: 0,
};

/** What an agent is held to without being told, see learning/habits.ts. */
export type HabitSwitches = {
  promises: boolean;
  corrections: boolean;
  failures: boolean;
};

export const NO_HABITS: HabitSwitches = {
  promises: false,
  corrections: false,
  failures: false,
};

export type ConversationOptions = {
  /** A shorter-output form of a shell command (rtk), or undefined to run it as it is. */
  shorten?: (command: string) => Promise<string | undefined>;
  /** What agents are told of that, while it happens. */
  shortenNote?: () => string | undefined;
  /** The Workstation folder as General sets it, `~` and all; empty for the default. */
  workstationFolder?: () => string;
  /** The owner's secrets: agents get them in the shell by name, masked in results, and are told their names. */
  secrets?: SecretStore;
  /** The run settings conversations follow by default; read at every use. */
  runDefaults?: () => RunDefaults;
  workerLimits?: () => WorkerLimits;
  /** Durable's stream, retry, queue and recovery settings beyond `runDefaults`; read at every use. */
  harness?: () => ExtraSettings;
  /** Code mode's limits per script, read once when Core starts. Default 256 MB and Durable's 5 minutes. */
  codemode?: { memoryLimitBytes?: number; timeoutMs?: number };
  /** The SQLite file Durable keeps everything in. */
  storagePath: string;
  /** The search index's SQLite file; beside the storage unless given. */
  searchPath?: string;
  /** Where the table for search by meaning is, once the owner got it. */
  meaningPath?: string;
  /** Where the hooks the owner said yes to are kept; in memory only unless given. */
  hooksPath?: string;
  /** Where background commands keep their output; a temporary folder unless given. */
  commandsPath?: string;
  /** The owner's folder was used on another computer, never on this one: Athena is told to check its setup/. */
  newComputer?: boolean;
  /** Every provider and its auth; see models/providers/host.ts. */
  models: Models;
  /** Brings a workspace that an older version kept up to date, before anything runs in it. */
  upToDate?: (state: WorkspaceState) => Promise<WorkspaceState>;
  /** The model a new conversation starts with. */
  defaultModel: ModelRef;
  /** The installed Claude Code, and whether everything runs on it. */
  claude?: { code: ClaudeCode; plans?: PlanWatch };
  /** Pause between the stub tool's output lines. */
  stubToolLineDelayMs: number | undefined;
  /** The model for Core's own small jobs (Preferences, Background model), or why there is none. */
  background?: BackgroundChoice["chosen"];
  /** The decision models of the owner's accounts, for decisions Core makes itself. */
  decisions?: Pick<ExtraModelChoice, "chosen">;
  /** A line on the subscriptions at or near their limit, for Athena and the coordinators; undefined when none is. */
  subscriptions?: () => string | undefined;
  /** What paid keys cost and the limits on it; nothing is limited without it. */
  spending?: Spending;
  /** Whether each turn of Athena or a Lead is read for notes (Preferences, Conversations). */
  learning?: () => boolean;
  /** The model that learns from past work, or why there is none. */
  learner?: BackgroundChoice["chosen"];
  /** Whether work that repeats leads to an offer in the Inbox; never unless given. */
  offers?: () => boolean;
  /** How often past work is reviewed; never unless given. */
  reviews?: () => "off" | "daily" | "weekly";
  /** Which habits are on (Preferences, Conversations); read at every use. */
  habits?: () => HabitSwitches;
  /** Whether agents may change the owner's whole home folder; not unless given. */
  wholeHome?: () => boolean;
  /** Whether copies of files are kept so that an agent's changes can be undone; on unless given. */
  undo?: () => boolean;
  /** Whether what agents change in the owner's folder is committed there; off unless given. */
  versions?: () => boolean;
  /** Continue turns the last process left unfinished; on unless false (tests). */
  resume?: boolean;
  /**
   * What a new conversation starts with when Preferences set it: a provider/model and a thinking level ("last": the
   * level used last). Read at every use; an empty or unknown model keeps the one used last.
   */
  newConversation?: () => { model: string; thinking: string };
  /** What a helper runs on where nothing names a model, and what writes summaries: as provider/model, or empty. */
  helperModel?: () => string;
  summaryModel?: () => string;
  /** What the studios that are on bring: skills, agents and hooks. */
  studioRoots?: StudioRoots;
  log: Logger;
  /** The owner's folder, whose `skills` folder holds the owner's Workstation skills. */
  workstationHome?: string;
  /**
   * This computer's own folder (`~/.workstation`): its discovery file, logs and sign-ins. An update
   * restarts the Core it names, so it must never be the owner's folder.
   */
  machineHome?: string;
  /** The owner's home folder, where skills are looked for; the real one unless given (tests). */
  userHome?: string;
  /** Where each answer that ends is written down. */
  activity?: ActivityLog;
  /** Admin mode and machine settings access for the global coordinator. */
  admin?: {
    mode: () => AdminMode;
    getSettings: () => Record<string, unknown>;
    setSetting: (key: string, value: unknown) => Promise<void>;
  };
};
