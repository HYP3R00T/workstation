// A setting that names a folder: typed, and saved when the box loses focus with a changed value.
import {
  type SettingKey,
  settingDefinition,
} from "@workstation/protocol/settings";
import { Input, SettingsRow } from "@workstation/ui";
import { useEffect, useState } from "react";
import { usePreferences } from "@/state/settings/preferences.tsx";

export function FolderRow({
  settingKey,
  placeholder,
  info,
}: {
  settingKey: SettingKey;
  placeholder: string;
  /** Instead of the setting's own description. */
  info?: string;
}) {
  const preferences = usePreferences();
  const value = String(preferences.value(settingKey) ?? "");
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const setting = settingDefinition(settingKey);
  return (
    <SettingsRow
      data-setting={settingKey}
      label={setting?.title ?? settingKey}
      htmlFor={`setting-${settingKey}`}
      info={info ?? setting?.description}
    >
      <Input
        id={`setting-${settingKey}`}
        value={draft}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const next = draft.trim();
          if (next !== value)
            void preferences.set(settingKey, next === "" ? null : next);
        }}
        className="h-8 font-mono text-xs"
      />
    </SettingsRow>
  );
}
