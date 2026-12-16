// The shared parts of the Advanced pages (Instructions, Agents, Skills, Tools), so they look and behave alike:
// the top bar with a count and the page's controls, one row anatomy (FoldRow) whose chevron slot is always reserved so
// names and switches share one column and one right edge, a group of rows that folds (FoldGroup), a section heading,
// a filter box and a view toggle. The design note is docs/discovery/settings-pages-redesign.md.
import { cn } from "cn";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  EyeIcon,
  PencilIcon,
  SearchIcon,
  SquareArrowOutUpRightIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible.tsx";
import { Switch } from "../ui/switch.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";
import { ControlButton } from "./ControlButton.tsx";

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

/** Open or shut for one group, remembered in this browser; shut until opened. */
export function useFolded(
  id: string,
  initial = false,
): [boolean, (next: boolean) => void] {
  const [open, setOpen] = useState(() => stored()[id] ?? initial);
  return [
    open,
    (next) => {
      setOpen(next);
      localStorage.setItem(KEY, JSON.stringify({ ...stored(), [id]: next }));
    },
  ];
}

/** The rows inside a group: one look for every list of switches. */
export const SWITCH_ROW = "flex h-7 items-center gap-2 pr-1";

/** The strip above a page's content: a quiet count on the left, the page's controls on the right in a fixed order. */
export function PageBar({
  count,
  countLabel,
  children,
}: {
  count?: number | string | undefined;
  /** What the count counts, for the tooltip and screen readers. */
  countLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-9 items-center gap-2 pb-1">
      {count === undefined ? null : (
        <span
          title={countLabel}
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-muted px-2 text-xs font-medium text-foreground/80 tabular-nums"
        >
          {count}
        </span>
      )}
      <div className="ml-auto flex items-center gap-1">{children}</div>
    </div>
  );
}

/** A section's heading line, with its own controls on the right. */
export function Section({
  title,
  count,
  countLabel,
  children,
  actions,
}: {
  title: string;
  count?: number | string | undefined;
  countLabel?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <div className="flex h-8 items-center gap-2">
        <h2 className="text-sm font-semibold text-foreground/80">{title}</h2>
        {count === undefined ? null : (
          <span
            title={countLabel}
            className="text-xs text-muted-foreground tabular-nums"
          >
            {count}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </div>
      {children}
    </section>
  );
}

/** A Section whose heading has a fold chevron, open or shut remembered in this browser under `id`. */
export function FoldSection({
  id,
  startOpen = true,
  actions,
  children,
  ...rest
}: {
  id: string;
  startOpen?: boolean;
  title: string;
  count?: number | string | undefined;
  countLabel?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useFolded(`section:${id}`, startOpen);
  return (
    <Section
      {...rest}
      actions={
        <>
          {actions}
          <ControlButton
            label={open ? "Fold" : "Unfold"}
            side="left"
            onClick={() => setOpen(!open)}
          >
            <ChevronDownIcon
              className={cn("transition-transform", !open && "-rotate-90")}
            />
          </ControlButton>
        </>
      }
    >
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleContent>{children}</CollapsibleContent>
      </Collapsible>
    </Section>
  );
}

/** A compact filter box; clearing it is the X. */
export function FilterBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="relative flex h-7 w-44 items-center">
      <SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
      <input
        aria-label={label}
        placeholder="Filter"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 w-full rounded-md border border-input bg-muted/40 pr-6 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
      />
      {value === "" ? null : (
        <button
          type="button"
          aria-label="Clear filter"
          onClick={() => onChange("")}
          className="absolute right-1.5 text-muted-foreground hover:text-foreground"
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </label>
  );
}

/** A row of icon options of which one is chosen; each says what it is in a tooltip. */
export function IconChoice<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string; icon: ReactNode }[];
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex h-7 items-center rounded-md bg-muted/70 p-0.5"
    >
      {options.map((option) => (
        <Tooltip key={option.value}>
          <TooltipTrigger
            render={
              // biome-ignore lint/a11y/useSemanticElements: a radio styled as an icon segment
              <button
                type="button"
                role="radio"
                aria-checked={option.value === value}
                aria-label={option.label}
                onClick={() => onChange(option.value)}
                className={cn(
                  "flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground [&>svg]:size-3.5",
                  option.value === value &&
                    "bg-background text-foreground shadow-xs",
                )}
              />
            }
          >
            {option.icon}
          </TooltipTrigger>
          <TooltipContent>{option.label}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** What opening a row gives: something to edit, something to read, or a way to the page where it is edited. */
export type RowKind = "edit" | "view" | "jump";
const KINDS: Record<RowKind, { icon: ReactNode; label: string }> = {
  edit: { icon: <PencilIcon />, label: "Opens to edit" },
  view: { icon: <EyeIcon />, label: "Opens to read; cannot be edited here" },
  jump: {
    icon: <SquareArrowOutUpRightIcon />,
    label: "Edited on another page",
  },
};

/** The icon that tells, before a row is opened, what is inside. */
export function KindMark({ kind }: { kind: RowKind }) {
  const { icon, label } = KINDS[kind];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={label}
            className="flex size-7 items-center justify-center text-muted-foreground [&>svg]:size-3.5"
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Height of every row, so the lists on the four pages share one rhythm. */
export const ROW = "h-9";

/**
 * One row: [chevron slot] [icon] name · meta ... [status] [actions] [switch]. The chevron slot is there for every row,
 * whether it opens or not, so names line up. Give `children` to make the row open.
 */
export function FoldRow({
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
      <div className={line} title={hint}>
        <div className="flex min-w-0 flex-1 items-center gap-2">{head}</div>
        {tail}
      </div>
    );
  return (
    <Collapsible
      {...(onOpenChange === undefined
        ? {}
        : { onOpenChange: (next: boolean) => onOpenChange(next) })}
      className={cn(
        "rounded-md has-data-[panel-open]:bg-muted/30",
        indent === 1 && "ml-6",
      )}
    >
      <div className={cn(line, "ml-0")} title={hint}>
        <CollapsibleTrigger
          aria-label={label}
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 self-stretch text-left"
        >
          {head}
        </CollapsibleTrigger>
        {tail}
      </div>
      <CollapsibleContent>
        <div className="flex flex-col gap-3 pr-2 pb-3 pl-8">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A group of rows that folds, with how many are on and one switch for all of them. Its rows are FoldRows with
 * `indent={1}`, so the group's chevron, icon and name line up one level above theirs.
 */
export function FoldGroup({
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
  onToggle: (value: boolean) => void;
  children: ReactNode;
  muted?: boolean | undefined;
  disabled?: boolean | undefined;
}) {
  const [open, setOpen] = useFolded(id);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div
        className={cn(
          "flex items-center gap-2 rounded-md px-2 hover:bg-muted/40",
          ROW,
          muted === true && "text-muted-foreground",
        )}
        title={hint}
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
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
            {on}/{of}
          </span>
        </CollapsibleTrigger>
        <Switch
          size="sm"
          aria-label={switchLabel}
          disabled={disabled === true || of === 0}
          checked={of > 0 && on === of}
          onCheckedChange={onToggle}
        />
      </div>
      <CollapsibleContent>
        <div className="flex flex-col pb-1">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** A small word chip in the status slot. */
export function Chip({
  children,
  tone = "muted",
  title,
}: {
  children: ReactNode;
  tone?: "muted" | "accent" | "danger";
  title?: string | undefined;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-5 items-center rounded-full px-2 text-xs whitespace-nowrap",
        tone === "muted" && "bg-muted text-muted-foreground",
        tone === "accent" && "bg-foreground/10 text-foreground",
        tone === "danger" && "bg-destructive/10 text-destructive",
      )}
    >
      {children}
    </span>
  );
}

/** A read-only block of text with a copy icon. */
export function ReadBlock({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn("group/read relative", className)}>
      <pre
        title={label}
        className="max-h-80 overflow-auto rounded-md bg-muted/50 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap"
      >
        {text}
      </pre>
      <div className="absolute top-1 right-1 opacity-0 transition-opacity group-hover/read:opacity-100 focus-within:opacity-100">
        <CopyButton text={text} label={`Copy ${label}`} />
      </div>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  return (
    <ControlButton
      label={label}
      onClick={() => void navigator.clipboard?.writeText(text)}
    >
      <CopyIcon />
    </ControlButton>
  );
}
