// How a Preferences page is laid out, declared once so every page agrees. A page is "narrow" (a centred column, for
// forms of a few rows) or "wide" (the whole area, for pages that are tables, grids or lists). Inside a page every
// setting is a SettingsRow: the name on the left, then one control column of a fixed width, so all controls on a page
// share one right edge and one width. A setting has no reset of its own: what is set is the setting, and a page offers
// one reset for all of it.
import type { PreferenceTab } from "@workstation/protocol/settings";
import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { cn } from "@/lib/utils.ts";

export const PAGE_WIDTH: Record<PreferenceTab, "narrow" | "wide"> = {
  appearance: "wide",
  keyboard: "wide",
  providers: "wide",
  tools: "wide",
  skills: "wide",
  coordinator: "narrow",
  instructions: "narrow",
  hooks: "narrow",
  codemode: "narrow",
  context: "narrow",
  advanced: "narrow",
  account: "narrow",
  connection: "narrow",
  agentdefs: "narrow",
  personas: "narrow",
};

/** The width of a narrow page; a project's settings page uses it too. */
export const NARROW = "mx-auto w-full max-w-3xl";

export function PageWidth({
  width,
  children,
}: {
  width: "narrow" | "wide";
  children: ReactNode;
}) {
  return (
    <div className={width === "narrow" ? NARROW : "w-full"}>{children}</div>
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
  children,
  ...rest
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  badges?: ReactNode;
  /** A row that belongs to the one above it. */
  indent?: boolean;
  children: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
  return (
    <div className="flex min-h-11 items-center gap-3 py-1.5" {...rest}>
      <div className={cn("min-w-0 flex-1", indent && "pl-5")}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label htmlFor={htmlFor} className="text-sm">
            {label}
          </label>
          {badges}
        </div>
        {hint === undefined || hint === "" ? null : (
          <p
            className="line-clamp-2 text-xs text-muted-foreground"
            title={hint}
          >
            {hint}
          </p>
        )}
      </div>
      <div className={cn("flex shrink-0 justify-end", CONTROL_WIDTH)}>
        {children}
      </div>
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
}: {
  label: string;
  id?: string;
  value: string;
  items: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        {...(id === undefined ? {} : { id })}
        className="w-full"
      >
        <SelectValue />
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
