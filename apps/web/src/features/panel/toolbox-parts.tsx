// Small parts of the toolbox.
import { cn } from "@workstation/ui";
import type { ReactNode } from "react";

export function Quiet({ children }: { children: ReactNode }) {
  return (
    <p className="py-6 text-center text-xs text-muted-foreground">{children}</p>
  );
}

export function Tool({
  icon,
  title,
  fact,
  active = false,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  fact: (string | undefined)[];
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-lg px-1.5 py-1.5 text-left outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4",
            active && "bg-foreground/15 text-foreground",
          )}
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm">{title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {fact.filter((part) => part !== undefined).join(" · ")}
          </span>
        </span>
      </button>
    </li>
  );
}

export function StartCard({
  icon,
  title,
  fact,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  fact: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start gap-1 rounded-lg bg-muted/60 p-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:text-muted-foreground"
    >
      {icon}
      <span className="text-sm font-medium">{title}</span>
      <span className="text-xs text-muted-foreground">{fact}</span>
    </button>
  );
}

export function Count({
  value,
  label,
  className,
  onClick,
}: {
  value: number;
  label: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
        value === 0 ? "bg-muted/60 text-muted-foreground" : className,
      )}
    >
      <span className="text-lg font-semibold tabular-nums">{value}</span>
      <span className="text-xs">{label}</span>
    </button>
  );
}
