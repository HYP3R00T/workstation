// One row of a list: [chevron slot] [icon] name · meta ... [status] [actions] [switch]. The chevron slot is kept for
// every row, whether it opens or not, so names and switches line up down a list. Give `children` and the row opens.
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

/** Height of every row, so the lists on the four pages share one rhythm. */
export const ROW = "h-9";

/**
 * One row: [chevron slot] [icon] name · meta ... [status] [actions] [switch]. The chevron slot is there for every row,
 * whether it opens or not, so names line up. Give `children` to make the row open.
 */
export function ListRow({
  icon,
  title,
  meta,
  hint,
  status,
  actions,
  trailing,
  switchProps,
  muted,
  label,
  children,
  indent = 0,
  onOpenChange,
  defaultOpen = false,
  titleClassName,
}: {
  icon?: ReactNode;
  title: ReactNode;
  /** Quiet text after the name (an id, a path). */
  meta?: ReactNode;
  /** The row's full description, on hover. */
  hint?: string | undefined;
  /** Chips: one or two at most. */
  status?: ReactNode;
  actions?: ReactNode;
  /** After the actions and before the switch: a kind mark or a count. */
  trailing?: ReactNode;
  switchProps?:
    | {
        checked: boolean;
        onChange: (value: boolean) => void;
        label: string;
        disabled?: boolean;
      }
    | undefined;
  muted?: boolean | undefined;
  /** Names the fold button for screen readers. */
  label?: string;
  children?: ReactNode;
  /** Levels of indent, for rows inside a group. */
  indent?: 0 | 1;
  /** Told when the row opens or shuts, so heavy content can be built only while open. */
  onOpenChange?: (open: boolean) => void;
  /** Starts open, as when something inside waits to be saved. */
  defaultOpen?: boolean;
  /** Gives the name a fixed width, so what follows it lines up down the list. */
  titleClassName?: string;
}) {
  const head = (
    <>
      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
        {children === undefined ? null : (
          <ChevronRightIcon className="size-3.5 transition-transform group-data-[panel-open]/trigger:rotate-90" />
        )}
      </span>
      {icon === undefined ? null : (
        <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4">
          {icon}
        </span>
      )}
      <span
        className={cn(
          "min-w-0 truncate text-sm",
          titleClassName,
          muted === true && "text-muted-foreground",
        )}
      >
        {title}
      </span>
      {meta === undefined ? null : (
        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
          {meta}
        </span>
      )}
    </>
  );
  const tail = (
    <>
      {status === undefined ? null : (
        <span className="flex shrink-0 items-center gap-1">{status}</span>
      )}
      {actions === undefined ? null : (
        <span className="flex shrink-0 items-center gap-0.5">{actions}</span>
      )}
      {trailing}
      {switchProps === undefined ? null : (
        <Switch
          size="sm"
          aria-label={switchProps.label}
          disabled={switchProps.disabled === true}
          checked={switchProps.checked}
          onCheckedChange={(value) => switchProps.onChange(value)}
        />
      )}
    </>
  );
  const line = cn(
    "group/row flex items-center gap-2 rounded-md px-2 hover:bg-muted/40",
    ROW,
    indent === 1 && "ml-6",
  );
  if (children === undefined)
    return (
      <Hint label={hint} render={<div className={line} />}>
        <div className="flex min-w-0 flex-1 items-center gap-2">{head}</div>
        {tail}
      </Hint>
    );
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      {...(onOpenChange === undefined
        ? {}
        : { onOpenChange: (next: boolean) => onOpenChange(next) })}
      className={cn(
        "rounded-md has-data-[panel-open]:bg-muted/30",
        indent === 1 && "ml-6",
      )}
    >
      <Hint label={hint} render={<div className={cn(line, "ml-0")} />}>
        <CollapsibleTrigger
          aria-label={label}
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 self-stretch text-left"
        >
          {head}
        </CollapsibleTrigger>
        {tail}
      </Hint>
      <CollapsibleContent>
        <div className="flex flex-col gap-3 pr-2 pb-3 pl-8">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
