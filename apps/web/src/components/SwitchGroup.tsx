// A group of switches that folds open and shut: a chevron, an optional icon, the name, how many are on, and one switch
// for the whole group, all on one header so a folded group still says what it holds. Tools and skills use this one
// component, so they look the same. Open or shut is remembered per group in this browser; groups start shut.
import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { cn } from "@/lib/utils.ts";

const KEY = "workstation.switch-groups";

function stored(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<
      string,
      boolean
    >;
  } catch {
    return {};
  }
}

/** The rows inside a group: one look for every list of switches. */
export const SWITCH_ROW = "flex h-7 items-center gap-2 pr-1";

export function SwitchGroup({
  id,
  title,
  icon,
  on,
  of,
  label,
  switchLabel,
  hint,
  muted,
  disabled,
  bare = false,
  onToggle,
  children,
}: {
  /** Names the group in the remembered state. */
  id: string;
  title: string;
  icon?: ReactNode;
  on: number;
  of: number;
  /** What the fold button is called, for screen readers. */
  label: string;
  switchLabel: string;
  hint?: string | undefined;
  muted?: boolean | undefined;
  disabled?: boolean | undefined;
  /** Rows draw their own padding and sit flush with the header, as on a settings page. */
  bare?: boolean;
  onToggle: (value: boolean) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => stored()[id] ?? false);
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        localStorage.setItem(KEY, JSON.stringify({ ...stored(), [id]: next }));
      }}
      className="rounded-md has-data-[panel-open]:bg-muted/30"
    >
      <div
        className={cn(
          "flex h-8 items-center gap-2 rounded-md hover:bg-muted/40",
          bare ? "px-0" : "px-1",
          muted && "text-muted-foreground",
        )}
        title={hint}
      >
        <CollapsibleTrigger
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-label={label}
        >
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
          {icon}
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {on}/{of}
          </span>
        </CollapsibleTrigger>
        <Switch
          size="sm"
          aria-label={switchLabel}
          disabled={disabled === true || of === 0}
          checked={of > 0 && on === of}
          onCheckedChange={(checked) => onToggle(checked)}
        />
      </div>
      <CollapsibleContent>
        <ul className={cn("flex flex-col pb-1", !bare && "pl-[2.375rem]")}>
          {children}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
