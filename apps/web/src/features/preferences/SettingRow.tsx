// One setting, drawn from its declaration: a switch for on/off, a list for a choice. Reset returns it to its default.
import type {
  SettingDefinition,
  SettingKey,
} from "@workstation/protocol/settings";
import { Switch } from "@/components/ui/switch.tsx";
import { SettingSelect, SettingsRow } from "./layout.tsx";
import { ScopeBadges } from "./ScopeBadges.tsx";
import { usePreferences } from "./use-preferences.tsx";

export function SettingRow({ setting }: { setting: SettingDefinition }) {
  const preferences = usePreferences();
  const key = setting.key as SettingKey;
  const value = preferences.value(key);
  const id = `setting-${setting.key}`;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor={id}
      hint={setting.description}
      badges={<ScopeBadges scopes={setting.scopes} applies={setting.applies} />}
    >
      {setting.type === "boolean" ? (
        <Switch
          id={id}
          checked={value === true}
          onCheckedChange={(checked) => void preferences.set(key, checked)}
        />
      ) : null}
      {setting.type === "enum" ? (
        <SettingSelect
          id={id}
          label={setting.title}
          value={String(value)}
          items={setting.options}
          onChange={(next) => void preferences.set(key, next)}
        />
      ) : null}
    </SettingsRow>
  );
}
