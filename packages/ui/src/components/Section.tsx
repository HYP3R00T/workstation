// One part of a page: a heading, an optional line on what it holds, a count, its own controls on the right, then its
// rows or controls. Give `foldId` and the whole heading folds it (the title, count and the space up to the actions are
// one button, with a chevron), open or shut remembered in this browser under that id.
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible.tsx";
import { Hint } from "./Hint.tsx";
import { useFolded } from "./use-folded.ts";

export function Section({
  title,
  line,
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
  /** What the section holds or changes, under the title. */
  line?: ReactNode;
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
    <>
      <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold">
        <span className="truncate">{title}</span>
        {badge}
      </h2>
      {count === undefined ? null : (
        <Hint
          label={countLabel}
          render={
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums" />
          }
        >
          {count}
        </Hint>
      )}
    </>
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
            <div className="flex min-h-7 items-center gap-2">{heading}</div>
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
      <header className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <CollapsibleTrigger
            aria-label={`${title}, ${open ? "fold" : "unfold"}`}
            className="-mx-2 flex min-h-7 min-w-0 items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {heading}
            <ChevronDownIcon
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform",
                !open && "-rotate-90",
              )}
            />
          </CollapsibleTrigger>
          {tail}
        </div>
        {right}
      </header>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
