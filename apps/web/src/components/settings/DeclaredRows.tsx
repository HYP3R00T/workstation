// Rows the pages share: the settings declared for a page drawn as they are declared, a row that is a fixed fact or a
// way to somewhere else, and a declared setting drawn as a step slider with its recommended steps marked.
import {
  choicesWith,
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
  type SettingKey,
  settingDefinition,
} from "@workstation/protocol/settings";
import {
  cn,
  IconButton,
  RecommendedMark,
  SettingsRow,
  Slider,
} from "@workstation/ui";
import { RotateCcwIcon } from "lucide-react";
import type { ReactNode } from "react";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { countsHere, useClaudeHere } from "@/state/settings/programs.ts";
import { OnlyOn } from "./OnlyOn.tsx";
import { SettingRow } from "./SettingRow.tsx";

/**
 * The settings declared for `tab` that draw themselves, or just `keys` of them in that order: those that can do something
 * on this computer.
 */
export function DeclaredRows({
  tab,
  keys,
  without,
}: {
  tab?: PreferenceTab;
  keys?: readonly SettingKey[];
  without?: readonly string[];
}) {
  const claudeHere = useClaudeHere();
  const all = SETTINGS as readonly SettingDefinition[];
  const settings =
    keys === undefined
      ? all.filter((setting) => setting.tab === tab && setting.custom !== true)
      : keys.flatMap((key) => {
          const found = settingDefinition(key);
          return found === undefined ? [] : [found];
        });
  const shown = settings.filter((setting) => countsHere(setting, claudeHere));
  return shown.map((setting) => (
    <SettingRow
      key={setting.key}
      setting={setting}
      {...(without === undefined ? {} : { without })}
    />
  ));
}

/** A row that is not a setting: a fixed fact, or a control kept elsewhere, with its action in the control column. */
export function Fact({
  title,
  children,
  action,
  wide,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  /** Several buttons: they take the row's right half. */
  wide?: boolean;
}) {
  return (
    <SettingsRow label={title} hint={children} wide={wide === true}>
      {action}
    </SettingsRow>
  );
}

/** A declared choice setting drawn as a slider over its options, with the recommended ones marked. */
export function SliderSetting({
  settingKey,
  steps,
  usual,
  recommended = [],
  recommendedText,
  ticks,
  format,
}: {
  settingKey: SettingKey;
  /** In place of the declared options, where they depend on the computer. */
  steps?: readonly Step[];
  usual?: Usual;
  recommended?: readonly string[];
  recommendedText?: string;
  ticks?: readonly string[];
  format?: (step: Step) => string;
}) {
  const preferences = usePreferences();
  const claudeHere = useClaudeHere();
  const setting = settingDefinition(settingKey);
  if (setting?.type !== "enum" || !countsHere(setting, claudeHere)) return null;
  const value = String(preferences.value(settingKey));
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      badges={<OnlyOn program={setting.runsOn} />}
      info={setting.description}
      wide
    >
      <StepSlider
        label={setting.title}
        steps={steps ?? choicesWith(setting, value)}
        value={value}
        onChange={(next) => void preferences.set(settingKey, next)}
        recommended={recommended}
        {...(usual === undefined ? {} : { usual })}
        {...(recommendedText === undefined ? {} : { recommendedText })}
        {...(ticks === undefined ? {} : { ticks })}
        {...(format === undefined ? {} : { format })}
      />
    </SettingsRow>
  );
}

export type Step = { value: string; label: string };

/** A choice that is not a step but leaves it to someone else, and is the recommended one. */
type Usual = {
  value: string;
  /** Such as "Claude's default". */
  label: string;
  /** The step it comes to now, where the thumb rests, faded, while it is chosen. */
  at: string;
};

/**
 * A value from a list of steps, on a slider. The chosen step's label shows above the track with the recommended mark
 * when it is a recommended one; the steps named in `ticks` (all when left out) are labelled under it. With `usual`, the
 * track is faded until a step is picked, and a button then goes back.
 */
export function StepSlider({
  label,
  steps: all,
  value,
  onChange,
  usual,
  recommended = [],
  recommendedText,
  ticks,
  format,
  disabled = false,
}: {
  label: string;
  steps: readonly Step[];
  value: string;
  onChange: (value: string) => void;
  usual?: Usual;
  /** The steps marked as recommended. */
  recommended?: readonly string[];
  /** What the mark says, such as "Recommended: 80–90%". */
  recommendedText?: string;
  /** Which steps get a label under the track. */
  ticks?: readonly string[];
  /** How the chosen step reads above the track; its label otherwise. */
  format?: (step: Step) => string;
  disabled?: boolean;
}) {
  const steps = all.filter((step) => step.value !== usual?.value);
  const unset = usual !== undefined && value === usual.value;
  const index = Math.max(
    0,
    steps.findIndex((step) => step.value === (unset ? usual.at : value)),
  );
  const current = unset ? usual : steps[index];
  const last = Math.max(1, steps.length - 1);
  const shown = ticks ?? steps.map((step) => step.value);
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex min-h-5 items-center gap-2">
        <span className="text-sm font-medium tabular-nums">
          {current === undefined
            ? ""
            : unset || format === undefined
              ? current.label
              : format(current)}
        </span>
        {current !== undefined &&
        (unset || recommended.includes(current.value)) ? (
          <RecommendedMark
            {...(recommendedText === undefined
              ? {}
              : { label: recommendedText })}
          />
        ) : null}
        {usual === undefined || unset ? null : (
          <IconButton
            label={`Back to ${usual.label}`}
            className="-my-1 ml-auto"
            onClick={() => onChange(usual.value)}
          >
            <RotateCcwIcon />
          </IconButton>
        )}
      </div>
      <div className="relative">
        <Slider
          aria-label={label}
          min={0}
          max={last}
          step={1}
          value={[index]}
          disabled={disabled}
          className={cn(unset && "opacity-45")}
          onValueChange={(next) => {
            const at = Array.isArray(next) ? next[0] : next;
            const step = steps[Math.round(Number(at))];
            if (step !== undefined && step.value !== value)
              onChange(step.value);
          }}
        />
        {/* The recommended steps, as small marks on the track. */}
        {recommended.map((item) => {
          const at = steps.findIndex((step) => step.value === item);
          if (at < 0) return null;
          return (
            <span
              key={item}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-500/70"
              style={{ left: `calc(6px + (100% - 12px) * ${at / last})` }}
            />
          );
        })}
      </div>
      <div className="relative h-4 text-[11px] text-muted-foreground">
        {steps.map((step, at) =>
          shown.includes(step.value) ? (
            <span
              key={step.value}
              className={cn(
                "absolute top-0 -translate-x-1/2 whitespace-nowrap tabular-nums",
                at === 0 && "translate-x-0",
                at === last && "-translate-x-full",
              )}
              style={{ left: `calc(6px + (100% - 12px) * ${at / last})` }}
            >
              {step.label}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}
