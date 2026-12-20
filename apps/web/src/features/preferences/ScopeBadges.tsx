// The levels a setting can be set at, and when a change takes effect: extra lines for the setting's info button, under
// what it does, rather than a second icon or a row of chips on every line.
import {
  SCOPE_TITLES,
  type SettingApplies,
  type SettingScope,
} from "@workstation/protocol/settings";

const APPLIES: Partial<Record<SettingApplies, string>> = {
  restart: "Takes effect when Core starts.",
  creation: "Applies to new conversations.",
};

export function scopeLines(
  scopes: readonly SettingScope[] | undefined,
  applies?: SettingApplies | undefined,
): string[] {
  const note = applies === undefined ? undefined : APPLIES[applies];
  return [
    ...(scopes === undefined || scopes.length === 0
      ? []
      : [
          `Can be set for: ${scopes.map((scope) => SCOPE_TITLES[scope]).join(", ")}.`,
        ]),
    ...(note === undefined ? [] : [note]),
  ];
}
