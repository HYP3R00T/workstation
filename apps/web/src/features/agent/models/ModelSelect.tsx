// A choice of model for a setting (the default model, the background model, an agent's model): only the models in the
// owner's model picker, from providers they are signed in to, and a first item that stands for none. A stored model
// that is no longer offered stays listed, marked, so the setting never silently changes. One of the program the agents do
// not run on now stays saved, and shows as none, which is what it means there.
import type { ProviderState } from "@workstation/protocol";
import { SettingSelect } from "@workstation/ui";
import { modelOn, useOnClaudeCode } from "@/state/settings/mode.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { pickerChoices } from "./ModelPicker.tsx";

/** The value that stands for none: a Select item needs a non-empty value. */
const NONE = "__none__";

export function ModelSelect({
  label,
  id,
  state,
  value: saved,
  none,
  off,
  onChange,
}: {
  label: string;
  id?: string;
  state: ProviderState | undefined;
  /** As provider/model, or "" for none. */
  value: string;
  /** What none means here, such as "Same as last" or "First words, no model". */
  none: string;
  /** The value that means no model at all, where the setting has one. */
  off?: string;
  onChange: (value: string | null) => void;
}) {
  const preferences = usePreferences();
  const value = modelOn(saved, useOnClaudeCode());
  const choices =
    state === undefined
      ? []
      : pickerChoices(
          state,
          (preferences.value("models.enabled") as string[] | undefined) ?? [],
        );
  const items = [
    { value: NONE, label: none },
    ...(off === undefined ? [] : [{ value: off, label: "Off" }]),
    ...choices.map((choice) => ({
      value: `${choice.provider}/${choice.modelId}`,
      label: choice.label,
    })),
  ];
  if (value !== "" && !items.some((item) => item.value === value))
    items.push({ value, label: `${value} (not in your picker)` });
  return (
    <SettingSelect
      label={label}
      {...(id === undefined ? {} : { id })}
      value={value === "" ? NONE : value}
      items={items}
      disabled={state === undefined}
      onChange={(next) => onChange(next === NONE ? null : next)}
    />
  );
}
