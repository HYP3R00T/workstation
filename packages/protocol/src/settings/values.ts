// A setting's value: its default, what it may be, and the choices it offers.
import type { SettingDefinition } from "./definition.ts";
import { SETTINGS, type SettingKey } from "./list.ts";
import { checkTheme, validAccent } from "./themes.ts";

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

type Choice = Extract<SettingDefinition, { type: "enum" }>;

function inRange({ range }: Choice, value: unknown): boolean {
  return (
    range !== undefined &&
    typeof value === "string" &&
    /^(0|[1-9]\d*)$/.test(value) &&
    Number(value) >= range.min &&
    Number(value) <= range.max
  );
}

/** What a choice offers: its options, with `value` among them when it is a number of the owner's own. */
export function choicesWith(
  setting: Choice,
  value: string,
): readonly { value: string; label: string }[] {
  const { options, range } = setting;
  if (range === undefined || options.some((option) => option.value === value))
    return options;
  const own = {
    value,
    label: `${Number(value).toLocaleString("en-US")}${range.unit}`,
  };
  // In order of size; a "0" (none, or no limit) keeps its place at either end.
  const bigger = options.findIndex(
    (option) => Number(option.value) > Number(value),
  );
  const last = options.findLastIndex((option) => option.value !== "0");
  const at = bigger === -1 ? last + 1 : bigger;
  return [...options.slice(0, at), own, ...options.slice(at)];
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
      return (
        setting.options.some((option) => option.value === value) ||
        inRange(setting, value)
      );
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
