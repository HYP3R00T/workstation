// The rows of a settings page in a SettingsGroup card. One setting: its name (with an info button when `info` explains
// it) and a hint for what is true now on the left, then one control column of a fixed width, so all controls on a page
// share one right edge. SettingSelect fills that column with a choice from a list. ComingSoonBadge and ComingSoonRow
// stand for a setting agreed but not built yet: greyed out, with a badge saying what it will do.
import { cn } from "cn";
import { ClockIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select.tsx";
import { Hint } from "./Hint.tsx";
import { InfoTip } from "./InfoTip.tsx";

/** The one width of every control in a settings row. */
export const CONTROL_WIDTH = "w-52";

export function SettingsRow({
  label,
  htmlFor,
  hint,
  info,
  badges,
  indent = false,
  disabled = false,
  wide = false,
  children,
  ...rest
}: {
  label: string;
  htmlFor?: string;
  /** What is true now, shown under the name: a problem, a count, what was found. */
  hint?: ReactNode;
  /** What the setting does, behind an info button beside the name. */
  info?: ReactNode;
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
          {info === undefined || info === "" ? null : (
            <InfoTip label={`About ${label}`}>{info}</InfoTip>
          )}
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
    <Hint
      label={about}
      render={
        <button
          type="button"
          aria-label={`Coming soon: ${about}`}
          className="inline-flex cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      }
    >
      {badge}
    </Hint>
  );
}

/** A setting for a feature not built yet: greyed out, with the badge, and how it will look when there is a control. */
export function ComingSoonRow({
  label,
  hint,
  info,
  about,
  preview,
  wide,
}: {
  label: string;
  hint?: ReactNode;
  /** What it will do, behind an info button beside the name. */
  info?: ReactNode;
  /** More on what it will do, for the badge's tooltip. */
  about?: string;
  /** The control it will have, drawn greyed out and unusable. */
  preview?: ReactNode;
  wide?: boolean;
}) {
  return (
    <SettingsRow
      label={label}
      hint={hint}
      info={info}
      disabled
      {...(wide === undefined ? {} : { wide })}
      badges={<ComingSoonBadge {...(about === undefined ? {} : { about })} />}
    >
      {preview}
    </SettingsRow>
  );
}

/** The card a page's settings rows sit in, a hairline between each row. */
export function SettingsGroup({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "divide-y divide-border/40 rounded-xl bg-muted/40",
        className,
      )}
    >
      {children}
    </div>
  );
}
