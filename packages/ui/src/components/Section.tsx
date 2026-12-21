// One part of a page: a heading with an info button on what it holds, an optional line on what is true now, a count, its own controls on the right, then its
// rows or controls. The count sits at the right end, before the actions. Give `foldId` and the whole heading bar, edge
// to edge, folds it (with a chevron at the start), open or shut remembered in this browser under that id.
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible.tsx";
import { Hint } from "./Hint.tsx";
import { InfoTip } from "./InfoTip.tsx";
import { useFolded } from "./use-folded.ts";

export function Section({
  title,
  line,
  info,
  badge,
  count,
  countLabel,
  actions,
  foldId,
  startOpen = true,
  className,
  children,
}: {
  title: string;
  /** What is true of the section now, under the title, such as a count of what it found. */
  line?: ReactNode;
  /** What the section holds or changes, behind an info button beside the title. */
  info?: ReactNode;
  /** Beside the title, such as a ComingSoonBadge for a part not built yet. */
  badge?: ReactNode;
  count?: number | string | undefined;
  /** What the count counts, for the tooltip and screen readers. */
  countLabel?: string;
  actions?: ReactNode;
  /** Makes the section fold, remembered in this browser under this id. */
  foldId?: string;
  /** Open the first time, before it was ever folded. */
  startOpen?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useFolded(`section:${foldId ?? title}`, startOpen);
  const heading = (
    <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold">
      <span className="truncate">{title}</span>
      {badge}
    </h2>
  );
  const counted =
    count === undefined ? null : (
      <Hint
        label={countLabel}
        render={
          <span className="relative shrink-0 text-xs text-muted-foreground tabular-nums" />
        }
      >
        {count}
      </Hint>
    );
  const about =
    info === undefined || info === "" ? null : (
      <InfoTip label={`About ${title}`}>{info}</InfoTip>
    );
  const tail = (
    <>
      {line === undefined ? null : (
        <p className="text-sm text-muted-foreground">{line}</p>
      )}
    </>
  );
  const right =
    actions === undefined ? null : (
      <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
    );
  if (foldId === undefined)
    return (
      <section
        aria-label={title}
        className={cn("flex flex-col gap-3", className)}
      >
        <header className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-h-7 items-center gap-2">
              {heading}
              {about}
              <div className="flex-1" />
              {counted}
            </div>
            {tail}
          </div>
          {right}
        </header>
        {children}
      </section>
    );
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={
        <section
          aria-label={title}
          className={cn("flex flex-col gap-3", className)}
        />
      }
    >
      <header className="flex flex-col gap-0.5">
        {/* The whole bar folds: the trigger covers it, and only the info button and the actions sit above it. */}
        <div className="relative -mx-2 flex min-h-9 items-center gap-2 rounded-lg px-2 hover:bg-muted/40 has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-ring/50">
          <CollapsibleTrigger
            aria-label={`${title}, ${open ? "fold" : "unfold"}`}
            className="absolute inset-0 rounded-lg outline-none"
          />
          <ChevronDownIcon
            className={cn(
              "pointer-events-none size-3.5 shrink-0 text-muted-foreground transition-transform",
              !open && "-rotate-90",
            )}
          />
          <div className="pointer-events-none min-w-0">{heading}</div>
          {about === null ? null : <div className="relative">{about}</div>}
          <div className="flex-1" />
          {counted}
          {right === null ? null : <div className="relative">{right}</div>}
        </div>
        {tail}
      </header>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
