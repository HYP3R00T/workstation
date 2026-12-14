// Unified page layout contract: consistent width presets, header bar, and section rhythm across every page.
import { cn } from "cn";
import type { ReactNode } from "react";

const PAGE_WIDTHS = {
  narrow: "mx-auto w-full max-w-3xl",
  medium: "mx-auto w-full max-w-5xl",
  wide: "w-full",
} as const;

export type PageWidthPreset = keyof typeof PAGE_WIDTHS;

/** Outer scrolling container for a page, enforcing consistent padding and max-width presets. */
export function PageShell({
  width = "narrow",
  header,
  className,
  children,
}: {
  width?: PageWidthPreset;
  /** Optional sticky/top PageHeader rendered above the padded body. */
  header?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      {header}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div
          className={cn("flex flex-col gap-6", PAGE_WIDTHS[width], className)}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** One consistent top bar for every page: icon, semibold title, optional scope/status, and right-aligned actions. */
export function PageHeader({
  icon,
  title,
  leading,
  actions,
  className,
}: {
  icon?: ReactNode;
  title: string;
  /** Optional back button or drawer toggle on narrow viewports. */
  leading?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex h-11 shrink-0 items-center gap-2 border-b border-border/50 px-4",
        className,
      )}
    >
      {leading}
      {icon === undefined ? null : (
        <span className="flex shrink-0 items-center text-muted-foreground [&_svg:not([class*='size-'])]:size-4">
          {icon}
        </span>
      )}
      <h1 className="min-w-0 truncate text-sm font-semibold">{title}</h1>
      {actions === undefined ? null : (
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {actions}
        </div>
      )}
    </header>
  );
}

/** A titled group of rows or controls with flush-left heading alignment and optional right-side actions. */
export function PageSection({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn("flex flex-col gap-2", className)}
    >
      <div className="flex min-h-7 items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-foreground/80">{title}</h2>
          {description === undefined ? null : (
            <p className="text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {actions === undefined ? null : (
          <div className="flex shrink-0 items-center gap-1">{actions}</div>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * Linear-style grouped settings card: a 1px-bordered `rounded-lg` surface with 1px hairline dividers
 * separating each setting row.
 */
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
        "divide-y divide-border/60 rounded-lg border border-border/75 bg-card/50 shadow-[inset_0_1px_0_0_oklch(1_0_0/4%)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** One row inside a `SettingsGroup`: title + muted description on the left, compact control on the right. */
export function SettingsItem({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-12 items-center justify-between gap-4 px-4 py-3",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {icon === undefined ? null : (
          <span className="flex shrink-0 items-center text-muted-foreground [&_svg:not([class*='size-'])]:size-4">
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {description === undefined ? null : (
            <p className="text-xs text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
