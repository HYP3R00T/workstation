// One setting, drawn from its declaration: a switch for on/off, a list for a choice. Reset returns it to its default.
import {
  choicesWith,
  type SettingDefinition,
  type SettingKey,
  validSettingValue,
} from "@workstation/protocol/settings";
import { Input, Switch, Textarea } from "@workstation/ui";
import { useEffect, useState } from "react";
import {
  allowNotifications,
  notificationProblem,
} from "@/features/notifications/use-notifications.ts";
import { SettingSelect, SettingsRow } from "./layout.tsx";
import { scopeLines } from "./ScopeBadges.tsx";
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
      info={[
        setting.description,
        ...scopeLines(setting.scopes, setting.applies),
      ]
        .filter(Boolean)
        .map((line) => <p key={line}>{line}</p>)}
      hint={
        problem === undefined ? undefined : (
          <span role="alert" className="text-destructive">
            {problem}
          </span>
        )
      }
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
        <ChoiceSetting
          id={id}
          setting={setting}
          value={String(value)}
          onChange={(next) => void preferences.set(key, next)}
        />
      ) : null}
    </SettingsRow>
  );
}

const OWN = "own-number";

/** A choice from its options and, where the setting takes any number in a range, one typed in. */
export function ChoiceSetting({
  id,
  setting,
  value,
  onChange,
}: {
  id?: string;
  setting: Extract<SettingDefinition, { type: "enum" }>;
  value: string;
  onChange: (value: string) => void;
}) {
  const [typing, setTyping] = useState(false);
  const { range } = setting;
  const choices = choicesWith(setting, value);
  if (range === undefined || !typing)
    return (
      <SettingSelect
        {...(id === undefined ? {} : { id })}
        label={setting.title}
        value={value}
        items={
          range === undefined
            ? choices
            : [...choices, { value: OWN, label: "Another number…" }]
        }
        onChange={(next) => (next === OWN ? setTyping(true) : onChange(next))}
      />
    );
  return (
    <Input
      type="number"
      autoFocus
      aria-label={`${setting.title}, from ${range.min} to ${range.max}${range.unit}`}
      min={range.min}
      max={range.max}
      defaultValue={value}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key !== "Escape") return;
        event.stopPropagation();
        setTyping(false);
      }}
      onBlur={(event) => {
        const next = String(Math.round(event.target.valueAsNumber));
        setTyping(false);
        if (next !== value && validSettingValue(setting, next)) onChange(next);
      }}
    />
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
