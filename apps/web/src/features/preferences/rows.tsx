// Rows the pages share: the settings declared for a page drawn as they are declared, a row that is a fixed fact or a
// way to somewhere else, and a declared setting drawn as a step slider with its recommended steps marked.
import {
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
  type SettingKey,
  settingDefinition,
} from "@workstation/protocol/settings";
import { SettingsRow, StepSlider } from "@workstation/ui";
import type { ReactNode } from "react";
import { SettingRow } from "./SettingRow.tsx";
import { usePreferences } from "./use-preferences.tsx";

/** The settings declared for `tab` that draw themselves, or just `keys` of them in that order. */
export function DeclaredRows({
  tab,
  keys,
}: {
  tab?: PreferenceTab;
  keys?: readonly SettingKey[];
}) {
  const all = SETTINGS as readonly SettingDefinition[];
  const settings =
    keys === undefined
      ? all.filter((setting) => setting.tab === tab && setting.custom !== true)
      : keys.flatMap((key) => {
          const found = settingDefinition(key);
          return found === undefined ? [] : [found];
        });
  return settings.map((setting) => (
    <SettingRow key={setting.key} setting={setting} />
  ));
}

/** A row that is not a setting: a fixed fact, or a control kept elsewhere, with its action in the control column. */
export function Fact({
  title,
  children,
  action,
  badges,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  badges?: ReactNode;
}) {
  return (
    <SettingsRow label={title} hint={children} badges={badges}>
      {action}
    </SettingsRow>
  );
}

/** A declared choice setting drawn as a slider over its options, with the recommended ones marked. */
export function SliderSetting({
  settingKey,
  recommended,
  recommendedText,
  ticks,
  format,
}: {
  settingKey: SettingKey;
  recommended: readonly string[];
  recommendedText?: string;
  ticks?: readonly string[];
  format?: (label: string) => string;
}) {
  const preferences = usePreferences();
  const setting = settingDefinition(settingKey);
  if (setting?.type !== "enum") return null;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      hint={setting.description}
      wide
    >
      <StepSlider
        label={setting.title}
        steps={setting.options}
        value={String(preferences.value(settingKey))}
        onChange={(next) => void preferences.set(settingKey, next)}
        recommended={recommended}
        {...(recommendedText === undefined ? {} : { recommendedText })}
        {...(ticks === undefined ? {} : { ticks })}
        {...(format === undefined
          ? {}
          : { format: (step) => format(step.label) })}
      />
    </SettingsRow>
  );
}
