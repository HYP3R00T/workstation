// Reading and changing Workstation's own settings.

import {
  type AdminMode,
  DEFAULT_ADMIN_MODE,
  SETTINGS,
  type SettingDefinition,
  settingDefinition,
  validSettingValue,
} from "@workstation/protocol/settings";
import { obj, opt, str } from "../../engine/schema.ts";
import { adminTool, modeRank } from "./tool.ts";

function optionsText({
  options,
  range,
}: Extract<SettingDefinition, { type: "enum" }>): string {
  return `${options.map((option) => option.value).join(", ")}${range === undefined ? "" : `, or any whole number from ${range.min} to ${range.max}`}`;
}

function parseSettingInput(setting: SettingDefinition, raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === "null") return null;
  if (setting.type === "boolean") {
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    throw new Error(
      `Setting "${setting.key}" expects "true", "false", or "null".`,
    );
  }
  if (setting.type === "stringList") {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (validSettingValue(setting, parsed)) return parsed;
    } catch {
      // Fall through to refusal.
    }
    throw new Error(
      `Setting "${setting.key}" expects a JSON array of strings (or "null").`,
    );
  }
  if (!validSettingValue(setting, trimmed)) {
    const hint =
      setting.type === "enum" ? ` Valid options: ${optionsText(setting)}.` : "";
    throw new Error(`Invalid value "${raw}" for "${setting.key}".${hint}`);
  }
  return trimmed;
}

export const adminGetSettings = adminTool({
  name: "admin_get_settings",
  deferred: true,
  globalOnly: true,
  label: "Inspect settings",
  summary: "List Workstation machine settings and their values.",
  description:
    "List Workstation machine settings (keys, titles, current values, and allowed options). Only for the global coordinator.",
  parameters: obj({
    tab: opt(
      str({
        description:
          "Optional preference tab filter (e.g. 'advanced', 'context', 'connection', 'codemode', 'coordinator').",
      }),
    ),
  }),
  replay: "safe",
  act: (args, _w, ops) => {
    const values = ops.getSettings?.() ?? {};
    const lines = (SETTINGS as readonly SettingDefinition[])
      .filter(
        (s) =>
          s.place === "machine" &&
          (args.tab === undefined || s.tab === args.tab.trim()),
      )
      .map((s) => {
        const current = s.key in values ? values[s.key] : s.default;
        const opts = s.type === "enum" ? ` [options: ${optionsText(s)}]` : "";
        return `${s.key} = ${JSON.stringify(current)}  (${s.title}${opts})`;
      });
    return lines.join("\n") || "No matching machine settings.";
  },
});

export const adminSetSetting = adminTool({
  name: "admin_set_setting",
  deferred: true,
  globalOnly: true,
  label: "Change settings",
  summary: "Modify Workstation machine settings and preferences.",
  description:
    "Change a Workstation machine setting by key (use admin_get_settings first to see keys and options). Only for the global coordinator; can lower coordinator.adminMode (e.g. 'read' for Inspect, or 'off'), but cannot raise it.",
  parameters: obj({
    key: str({ description: "The setting key from admin_get_settings." }),
    value: str({
      description:
        "The new value (for booleans pass 'true' or 'false'; pass 'null' to reset to default).",
    }),
  }),
  replay: "safe",
  act: async (args, _w, ops) => {
    if (ops.setSetting === undefined)
      throw new Error("Settings cannot be changed here.");
    const key = args.key.trim();
    const setting = settingDefinition(key);
    if (setting === undefined) throw new Error(`No setting "${key}".`);
    if (setting.place !== "machine")
      throw new Error(
        `"${key}" is kept per browser and cannot be changed by Core.`,
      );
    if (setting.ownerOnly === true)
      throw new Error(
        `Only the person changes "${key}", in Preferences. Tell them what you would set and why.`,
      );
    const parsed = parseSettingInput(setting, args.value);
    if (key === "coordinator.adminMode") {
      const current = ops.adminMode?.() ?? DEFAULT_ADMIN_MODE;
      const effective = (parsed ?? setting.default) as AdminMode;
      if (modeRank(effective) > modeRank(current))
        throw new Error(
          `Cannot raise Admin mode above "${current}". Only the owner can raise Admin mode in Preferences.`,
        );
    }
    await ops.setSetting(key, parsed);
    return parsed === null
      ? `Reset "${key}" (${setting.title}) to its default (${JSON.stringify(setting.default)}).`
      : `Set "${key}" (${setting.title}) to ${JSON.stringify(parsed)}.`;
  },
});
