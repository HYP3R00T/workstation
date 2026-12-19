// A value from a list of steps, on a slider: the chosen step's label above the track, the steps' labels under it, and
// the recommended ones marked.
import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Slider } from "../ui/slider.tsx";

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
