// The parts every Preferences page is built from, so a change to how settings look is made once:
//
// - SettingsSection: one part of a page, a heading and a line on what it changes, then its rows or controls.
// - SettingsRow: one setting, its name and hint on the left, then one control column of a fixed width, so all
//   controls on a page share one right edge. `disabled` greys it out.
// - SettingSelect: a choice from a list, filling the control column.
// - ComingSoonBadge and ComingSoonRow: a feature agreed but not built yet. Every one has its greyed-out entry first,
//   with a badge whose tooltip says what it will do.
// - RecommendedMark: the "Recommended" note beside a value; never a hard-coded choice, only a mark.
// - StepSlider: a value from a list of steps on a slider, with the steps' labels under it and the recommended ones
//   marked on the track.
// - ChoiceGrid and ChoiceCard: pick one of a few things by how they look (a font, a scene), a check on the chosen one.
import { CheckIcon, ClockIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/utils.ts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select.tsx";
import { Slider } from "../ui/slider.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";

/** One part of a settings page: a heading, a line on what it changes, then its rows or controls. */
export function SettingsSection({
  title,
  line,
  badge,
  actions,
  className,
  children,
}: {
  title: string;
  line?: ReactNode;
  /** Beside the title, such as a ComingSoonBadge for a part not built yet. */
  badge?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn("flex flex-col gap-3", className)}
    >
      <header className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
            {title}
            {badge}
          </h3>
          {line === undefined ? null : (
            <p className="text-sm text-muted-foreground">{line}</p>
          )}
        </div>
        {actions === undefined ? null : (
          <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
        )}
      </header>
      {children}
    </section>
  );
}

/** The one width of every control in a settings row. */
export const CONTROL_WIDTH = "w-52";

export function SettingsRow({
  label,
  htmlFor,
  hint,
  badges,
  indent = false,
  disabled = false,
  wide = false,
  children,
  ...rest
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  badges?: ReactNode;
  /** A row that belongs to the one above it. */
  indent?: boolean;
  /** Greyed out and not usable, such as a feature that is coming. */
  disabled?: boolean;
  /** A control wider than the column, such as a slider; it takes the row's right half. */
  wide?: boolean;
  children?: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div
      aria-disabled={disabled || undefined}
      className="flex min-h-12 items-center gap-4 px-4 py-3 max-[640px]:flex-wrap"
      {...rest}
    >
      <div
        className={cn(
          "min-w-0 flex-1",
          indent && "pl-5",
          disabled && "opacity-55",
        )}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label htmlFor={htmlFor} className="text-sm font-medium">
            {label}
          </label>
          {badges}
        </div>
        {hint === undefined || hint === "" ? null : (
          <p className="line-clamp-3 text-xs text-muted-foreground">{hint}</p>
        )}
      </div>
      {children === undefined ? null : (
        <div
          className={cn(
            "flex shrink-0 justify-end",
            wide ? "w-1/2 min-w-52 max-[640px]:w-full" : CONTROL_WIDTH,
            disabled && "pointer-events-none opacity-55",
          )}
          inert={disabled || undefined}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** A choice from a list, filling the control column. */
export function SettingSelect({
  label,
  id,
  value,
  items,
  onChange,
  disabled = false,
  placeholder,
}: {
  label: string;
  id?: string;
  value: string;
  items: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  return (
    <Select
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onChange(next as string);
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        {...(id === undefined ? {} : { id })}
        className="w-full"
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent align="end">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** "Coming soon", with what it will do in its tooltip. */
export function ComingSoonBadge({ about }: { about?: string }) {
  const badge = (
    <span className="inline-flex h-5 items-center gap-1 rounded-full bg-muted px-2 text-[11px] font-medium text-muted-foreground [&_svg]:size-3">
      <ClockIcon aria-hidden="true" />
      Coming soon
    </span>
  );
  if (about === undefined) return badge;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="inline-flex cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
        aria-label={`Coming soon: ${about}`}
      >
        {badge}
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-72">
        {about}
      </TooltipContent>
    </Tooltip>
  );
}

/** A setting for a feature not built yet: greyed out, with the badge, and how it will look when there is a control. */
export function ComingSoonRow({
  label,
  hint,
  about,
  preview,
  wide,
}: {
  label: string;
  hint: ReactNode;
  /** What it will do, for the badge's tooltip; the hint when left out. */
  about?: string;
  /** The control it will have, drawn greyed out and unusable. */
  preview?: ReactNode;
  wide?: boolean;
}) {
  return (
    <SettingsRow
      label={label}
      hint={hint}
      disabled
      {...(wide === undefined ? {} : { wide })}
      badges={
        <ComingSoonBadge
          {...(about !== undefined
            ? { about }
            : typeof hint === "string"
              ? { about: hint }
              : {})}
        />
      }
    >
      {preview}
    </SettingsRow>
  );
}

/** The note that a value is the one most people should keep. */
export function RecommendedMark({ children }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-success [&_svg]:size-3.5">
      <CheckIcon aria-hidden="true" />
      {children ?? "Recommended"}
    </span>
  );
}

export type Step = { value: string; label: string };

/**
 * A value from a list of steps, on a slider. The chosen step's label shows above the track with the recommended mark
 * when it is a recommended one; the steps named in `ticks` (all when left out) are labelled under it.
 */
export function StepSlider({
  label,
  steps,
  value,
  onChange,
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
  const index = Math.max(
    0,
    steps.findIndex((step) => step.value === value),
  );
  const current = steps[index];
  const last = Math.max(1, steps.length - 1);
  const shown = ticks ?? steps.map((step) => step.value);
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex min-h-5 items-center gap-2">
        <span className="text-sm font-medium tabular-nums">
          {current === undefined
            ? ""
            : format === undefined
              ? current.label
              : format(current)}
        </span>
        {current !== undefined && recommended.includes(current.value) ? (
          <RecommendedMark>{recommendedText}</RecommendedMark>
        ) : null}
      </div>
      <div className="relative">
        <Slider
          aria-label={label}
          min={0}
          max={last}
          step={1}
          value={[index]}
          disabled={disabled}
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

/** Cards to pick one from, in as many columns as fit. */
export function ChoiceGrid({
  label,
  min = 150,
  className,
  children,
}: {
  label: string;
  /** The narrowest a card gets, in px. */
  min?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("grid gap-2.5", className)}
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`,
      }}
    >
      {children}
    </div>
  );
}

/** One card in a ChoiceGrid: what it looks like, its name, a check when chosen; actions show on hover. */
export function ChoiceCard({
  name,
  detail,
  chosen,
  onChoose,
  preview,
  actions,
  disabled = false,
}: {
  name: string;
  detail?: string;
  chosen: boolean;
  onChoose: () => void;
  /** How it looks: drawn in the card's top. */
  preview: ReactNode;
  actions?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div
      className={cn(
        "group/choice relative flex flex-col overflow-hidden rounded-xl bg-muted/40 ring-1 ring-transparent transition-shadow",
        chosen ? "ring-2 ring-primary" : "hover:ring-border",
        disabled && "opacity-55",
      )}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a card that is one choice of a radiogroup, as ARIA's radio pattern draws it; a native radio cannot hold the preview */}
      <button
        type="button"
        role="radio"
        aria-checked={chosen}
        aria-label={name}
        disabled={disabled}
        onClick={onChoose}
        className="flex flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex min-h-16 items-center px-3 pt-3">{preview}</div>
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{name}</span>
            {detail === undefined ? null : (
              <span className="block truncate text-xs text-muted-foreground">
                {detail}
              </span>
            )}
          </span>
          {chosen ? (
            <CheckIcon
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
          ) : null}
        </div>
      </button>
      {actions === undefined ? null : (
        <div className="absolute top-1.5 right-1.5 flex gap-0.5 opacity-0 transition-opacity group-focus-within/choice:opacity-100 group-hover/choice:opacity-100">
          {actions}
        </div>
      )}
    </div>
  );
}
