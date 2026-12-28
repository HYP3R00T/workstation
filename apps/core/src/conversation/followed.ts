// What the conversations follow in Preferences, read at every use so that a change counts from the next answer.
import {
  type AdminMode,
  DEFAULT_ADMIN_MODE,
} from "@workstation/protocol/settings";
import type { PreferencesStore } from "../base/preferences/store.ts";
import type { Mode } from "../models/claude-code/mode.ts";
import { harnessSettingsFrom } from "./host/harness-settings.ts";
import type { ConversationOptions } from "./options.ts";

export const followed = (preferences: PreferencesStore, mode: Mode) =>
  ({
    learning: () => preferences.value("coordinator.learning") !== false,
    offers: () => preferences.value("learning.offers") !== false,
    reviews: () =>
      preferences.value("learning.review") as "off" | "daily" | "weekly",
    habits: () => ({
      promises: preferences.value("habits.promises") !== false,
      corrections: preferences.value("habits.corrections") !== false,
      failures: preferences.value("habits.failures") !== false,
    }),
    wholeHome: () => preferences.value("agents.wholeHome") === true,
    undo: () => preferences.value("undo.keep") !== false,
    versions: () => preferences.value("workstation.versions") === true,
    newConversation: () => ({
      model: String(preferences.value("models.defaultModel") ?? ""),
      thinking: String(preferences.value("models.defaultThinking") ?? "last"),
    }),
    helperModel: () =>
      mode.ref(String(preferences.value("models.helpers") ?? "")),
    summaryModel: () =>
      mode.ref(String(preferences.value("models.summaries") ?? "")),
    admin: {
      mode: () =>
        (preferences.value("coordinator.adminMode") as AdminMode | undefined) ??
        DEFAULT_ADMIN_MODE,
      getSettings: () => preferences.get().values,
      setSetting: async (key, value) => {
        await preferences.patch({
          revision: preferences.get().revision,
          set: { [key]: value },
        });
      },
    },
    runDefaults: () => ({
      autoCompaction: preferences.value("agent.autoCompaction") !== false,
      maxTurns: Number(preferences.value("agent.maxTurns")) || 0,
      retries: Number(preferences.value("agent.retries") ?? 3),
      // "default" is no number: Claude Code goes by its own.
      claudeLimit:
        Number(preferences.value("claudeCode.contextLimit")) || undefined,
      compaction: {
        keepRecentTokens: Number(
          preferences.value("agent.compactionKeepRecent"),
        ),
        backgroundTokens: Number(
          preferences.value("agent.compactionBackground"),
        ),
      },
      context: {
        limit: Number(preferences.value("context.limit")) || 0,
        summarizeAt: Number(preferences.value("context.summarizeAt")) || 85,
      },
    }),
    workerLimits: () => ({
      atOnce: Number(preferences.value("agent.workersAtOnce")) || 0,
      minutes: Number(preferences.value("agent.taskMinutes")) || 0,
      tokens: Number(preferences.value("agent.taskTokens")) || 0,
    }),
    harness: () => harnessSettingsFrom((key) => preferences.value(key)),
    codemode: {
      memoryLimitBytes:
        Number(preferences.value("codemode.memoryLimit")) * 1024 * 1024,
      // 0 is no limit.
      timeoutMs:
        Number(preferences.value("codemode.timeout")) * 1000 ||
        Number.POSITIVE_INFINITY,
    },
  }) satisfies Partial<ConversationOptions>;
