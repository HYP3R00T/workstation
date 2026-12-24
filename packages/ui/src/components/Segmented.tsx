// A short row of choices of which one is picked: one grey track with the chosen one raised. An option's hint shows on
// hover; with `iconsOnly` the icon stands alone and its label is the hint.
import type { ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group.tsx";
import { Hint } from "./Hint.tsx";

export function Segmented<Value extends string>({
  label,
  value,
  options,
  onChange,
  iconsOnly = false,
  className,
}: {
  label: string;
  /** One of the options, or something else for none picked. */
  value: Value;
  options: readonly {
    value: NoInfer<Value>;
    label: string;
    icon?: ReactNode;
    hint?: string;
    disabled?: boolean;
  }[];
  onChange?: (value: Value) => void;
  iconsOnly?: boolean;
  className?: string;
}) {
  return (
    <ToggleGroup
      variant="segmented"
      aria-label={label}
      value={[value]}
      onValueChange={([next]) => {
        if (next !== undefined) onChange?.(next);
      }}
      className={className}
    >
      {options.map((option) => (
        <Hint
          key={option.value}
          label={iconsOnly ? option.label : option.hint}
          render={
            <ToggleGroupItem
              value={option.value}
              disabled={option.disabled === true}
              {...(iconsOnly ? { "aria-label": option.label } : {})}
            />
          }
        >
          {option.icon}
          {iconsOnly ? null : option.label}
        </Hint>
      ))}
    </ToggleGroup>
  );
}
