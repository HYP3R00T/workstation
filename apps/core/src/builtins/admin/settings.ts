// Reading and changing Workstation's own settings.

import {
  type AdminMode,
  DEFAULT_ADMIN_MODE,
  SETTINGS,
  type SettingDefinition,
  settingDefinition,
  validSettingValue,
} from "@workstation/protocol/settings";
import { obj, oneOf, opt, str } from "../../engine/schema.ts";
import type { AdminOps } from "./ops.ts";
import { adminTool, modeRank, need } from "./tool.ts";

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

function listSettings(tab: string | undefined, ops: AdminOps): string {
  const values = ops.getSettings?.() ?? {};
  const lines = (SETTINGS as readonly SettingDefinition[])
    .filter(
      (s) =>
        s.place === "machine" && (tab === undefined || s.tab === tab.trim()),
    )
    .map((s) => {
      const current = s.key in values ? values[s.key] : s.default;
      const opts = s.type === "enum" ? ` [options: ${optionsText(s)}]` : "";
      return `${s.key} = ${JSON.stringify(current)}  (${s.title}${opts})`;
    });
  return lines.join("\n") || "No matching machine settings.";
}

async function changeSetting(
  args: { key: string; value: string },
  ops: AdminOps,
): Promise<string> {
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
}

export const adminSettings = adminTool({
  name: "admin_settings",
  deferred: true,
  globalOnly: true,
  label: "Settings",
  summary: "Read and change Workstation machine settings and preferences.",
  description:
    "Workstation's machine settings, only for the global coordinator. list: read the settings, with their keys, titles, current values and allowed options. set: change a setting by its `key` (list first to see keys and options); it can lower coordinator.adminMode (e.g. 'read' for Inspect, or 'off'), but cannot raise it.",
  parameters: obj({
    action: oneOf(["list", "set"]),
    tab: opt(
      str({
        description:
          "list: only this preference tab (e.g. 'advanced', 'context', 'connection', 'codemode', 'coordinator').",
      }),
    ),
    key: opt(str({ description: "set: the setting's key from list." })),
    value: opt(
      str({
        description:
          "set: the new value (for booleans pass 'true' or 'false'; pass 'null' to reset to default).",
      }),
    ),
  }),
  replay: "safe",
  act: (args, _w, ops) =>
    args.action === "list"
      ? listSettings(args.tab, ops)
      : changeSetting(
          {
            key: need(args.key, "the setting's key"),
            value: need(args.value, "the new value"),
          },
          ops,
        ),
});
