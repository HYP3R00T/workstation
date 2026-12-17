// One setting, drawn from its declaration: a switch for on/off, a list for a choice. Reset returns it to its default.
import type {
  SettingDefinition,
  SettingKey,
} from "@workstation/protocol/settings";
import { Switch, Textarea } from "@workstation/ui";
import { useEffect, useState } from "react";
import {
  allowNotifications,
  notificationProblem,
} from "@/features/notifications/use-notifications.ts";
import { SettingSelect, SettingsRow } from "./layout.tsx";
import { ScopeBadges } from "./ScopeBadges.tsx";
import { usePreferences } from "./use-preferences.tsx";

export function SettingRow({ setting }: { setting: SettingDefinition }) {
  const preferences = usePreferences();
  const key = setting.key as SettingKey;
  const value = preferences.value(key);
  const id = `setting-${setting.key}`;
  const [problem, setProblem] = useState<string>();
  const change = async (checked: boolean) => {
    // Desktop notifications need the browser's permission, asked for when they are switched on.
    if (checked && key === "notifications.desktop") {
      if (!(await allowNotifications())) {
        setProblem(
          notificationProblem() ?? "The browser did not allow notifications.",
        );
        return;
      }
    }
    setProblem(undefined);
    await preferences.set(key, checked);
  };
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor={id}
      hint={
        problem === undefined ? (
          setting.description
        ) : (
          <>
            {setting.description}{" "}
            <span role="alert" className="text-destructive">
              {problem}
            </span>
          </>
        )
      }
      badges={<ScopeBadges scopes={setting.scopes} applies={setting.applies} />}
    >
      {setting.type === "boolean" ? (
        <Switch
          id={id}
          checked={value === true}
          onCheckedChange={(checked) => void change(checked)}
        />
      ) : null}
      {setting.type === "string" ? (
        <StringSetting
          id={id}
          label={setting.title}
          value={typeof value === "string" ? value : ""}
          maxLength={setting.maxLength}
          onSave={(next) => void preferences.set(key, next)}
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

/** A text setting: edited freely, saved when the box loses focus with a changed value. */
function StringSetting({
  id,
  label,
  value,
  maxLength,
  onSave,
}: {
  id: string;
  label: string;
  value: string;
  maxLength: number;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <Textarea
      id={id}
      aria-label={label}
      value={draft}
      maxLength={maxLength}
      placeholder="Empty: Durable's own values"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== value) onSave(draft);
      }}
      className="max-h-48 min-h-16 w-full font-mono text-xs md:text-xs"
    />
  );
}
