// A folding group of switch rows: its name, how many are on, and one switch that turns all of them on or off.
import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible.tsx";
import { Switch } from "../ui/switch.tsx";
import { Hint } from "./Hint.tsx";
import { ROW } from "./ListRow.tsx";
import { useFolded } from "./use-folded.ts";
/**
 * A group of rows that folds, with how many are on and one switch for all of them. Its rows are ListRows with
 * `indent={1}`, so the group's chevron, icon and name line up one level above theirs.
 */
export function SwitchGroup({
  id,
  title,
  icon,
  on,
  of,
  hint,
  label,
  switchLabel,
  onToggle,
  children,
  muted,
  disabled,
}: {
  /** Names the open state remembered in this browser. */
  id: string;
  title: string;
  icon?: ReactNode;
  on: number;
  of: number;
  hint?: string | undefined;
  /** What the fold button is called, for screen readers; by default the title with the count. */
  label?: string;
  switchLabel: string;
  /** Without one its rows have no switches, and it has neither a count nor a switch. */
  onToggle?: (value: boolean) => void;
  children: ReactNode;
  muted?: boolean | undefined;
  disabled?: boolean | undefined;
}) {
  const [open, setOpen] = useFolded(id);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Hint
        label={hint}
        render={
          <div
            className={cn(
              "flex items-center gap-2 rounded-md px-2 hover:bg-muted/40",
              ROW,
              muted === true && "text-muted-foreground",
            )}
          />
        }
      >
        <CollapsibleTrigger
          aria-label={label ?? `${title}, ${on} of ${of} on`}
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 self-stretch text-left"
        >
          <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
            <ChevronRightIcon className="size-3.5 transition-transform group-data-[panel-open]/trigger:rotate-90" />
          </span>
          {icon === undefined ? null : (
            <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4">
              {icon}
            </span>
          )}
          <span className="min-w-0 truncate text-sm font-medium">{title}</span>
          {onToggle === undefined ? null : (
            <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
              {on}/{of}
            </span>
          )}
        </CollapsibleTrigger>
        {onToggle === undefined ? null : (
          <Switch
            size="sm"
            aria-label={switchLabel}
            disabled={disabled === true || of === 0}
            checked={of > 0 && on === of}
            onCheckedChange={onToggle}
          />
        )}
      </Hint>
      <CollapsibleContent>
        <div className="flex flex-col pb-1">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
