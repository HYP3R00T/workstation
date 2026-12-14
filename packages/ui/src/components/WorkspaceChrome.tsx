// Self-contained 4-region workspace shell (Primary sidebar, Secondary sidebar, Main stage, Right inspector, Status bar)
// for previewing layout proportions, collapse animations, hover-only actions, and page widths together.
import { cn } from "cn";
import {
  ChevronRightIcon,
  CommandIcon,
  PanelLeftDashedIcon,
  PanelLeftIcon,
  PanelRightIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Kbd } from "../ui/kbd.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";
import { ControlButton } from "./ControlButton.tsx";
import { FilterHeader } from "./FilterHeader.tsx";

export type PrimaryNavItem = {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: string | number;
};

/**
 * Interactive workspace frame combining Primary Sidebar (with optional footer avatar slot),
 * Secondary Sidebar (with FilterHeader), Main Content, Right Sidebar, and a rich ambient Status Bar.
 */
export function WorkspaceChrome({
  nav,
  activeNav,
  onSelectNav,
  primaryFooter,
  secondaryTitle,
  secondaryCount,
  secondaryFilter,
  onSecondaryFilterChange,
  secondaryHeaderActions,
  secondaryContent,
  rightTitle,
  rightHeaderActions,
  rightContent,
  connectionLabel = "Connected · This computer",
  projectLabel,
  onOpenCommands,
  statusRight,
  animated = true,
  children,
}: {
  nav: readonly PrimaryNavItem[];
  activeNav: string;
  onSelectNav: (id: string) => void;
  /** Optional footer renderer receiving `compact` (`!primaryOpen`) for AvatarButton / Settings. */
  primaryFooter?: (compact: boolean) => ReactNode;
  secondaryTitle: string;
  secondaryCount?: number | string;
  secondaryFilter?: string;
  onSecondaryFilterChange?: (next: string) => void;
  secondaryHeaderActions?: ReactNode;
  secondaryContent: ReactNode;
  rightTitle: string;
  rightHeaderActions?: ReactNode;
  rightContent: ReactNode;
  connectionLabel?: string;
  projectLabel?: string;
  onOpenCommands?: () => void;
  statusRight?: ReactNode;
  animated?: boolean;
  children: ReactNode;
}) {
  const [primaryOpen, setPrimaryOpen] = useState(true);
  const [secondaryOpen, setSecondaryOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);

  const motion = animated
    ? "transition-[width,opacity] duration-(--motion-duration) ease-(--motion-ease)"
    : "";

  return (
    <div className="flex h-[540px] w-full flex-col overflow-hidden rounded-lg border border-border/80 bg-sidebar text-foreground shadow-sm">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Primary Sidebar */}
        <aside
          aria-label="Primary sidebar"
          className={cn(
            "flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar p-1.5 text-sidebar-foreground",
            motion,
            primaryOpen ? "w-44" : "w-12",
          )}
        >
          <nav className="flex flex-1 flex-col gap-0.5">
            {nav.map((item) => {
              const selected = item.id === activeNav;
              const btn = (
                <button
                  key={item.id}
                  type="button"
                  aria-current={selected ? "page" : undefined}
                  aria-label={primaryOpen ? undefined : item.label}
                  onClick={() => onSelectNav(item.id)}
                  className={cn(
                    "flex h-7 items-center rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
                    primaryOpen
                      ? "w-full gap-2.5 px-2"
                      : "mx-auto w-8 justify-center px-0",
                    animated &&
                      "transition-colors duration-(--motion-duration)",
                    selected
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground [&_svg]:text-sidebar-primary"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                  )}
                >
                  {item.icon}
                  {primaryOpen ? (
                    <>
                      <span className="min-w-0 flex-1 truncate text-left">
                        {item.label}
                      </span>
                      {item.badge === undefined ? null : (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </>
                  ) : null}
                </button>
              );

              if (primaryOpen) return btn;

              return (
                <Tooltip key={item.id}>
                  <TooltipTrigger render={btn} />
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </nav>
          {primaryFooter === undefined ? null : (
            <div
              className={cn(
                "mt-auto flex flex-col gap-1 pt-2",
                !primaryOpen && "items-center",
              )}
            >
              {primaryFooter(!primaryOpen)}
            </div>
          )}
        </aside>

        {/* Left Secondary Sidebar */}
        {secondaryOpen ? (
          <aside
            aria-label="Secondary sidebar"
            className={cn(
              "flex w-56 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground",
              motion,
            )}
          >
            <FilterHeader
              title={secondaryTitle}
              {...(secondaryCount === undefined
                ? {}
                : { count: secondaryCount })}
              {...(secondaryHeaderActions === undefined
                ? {}
                : { actions: secondaryHeaderActions })}
              {...(secondaryFilter === undefined
                ? {}
                : { filterValue: secondaryFilter })}
              {...(onSecondaryFilterChange === undefined
                ? {}
                : { onFilterChange: onSecondaryFilterChange })}
            />
            <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
              {secondaryContent}
            </div>
          </aside>
        ) : null}

        {/* Main Content Area */}
        <main className="min-w-0 flex-1 overflow-hidden bg-background">
          {children}
        </main>

        {/* Right Sidebar / Inspector */}
        {rightOpen ? (
          <aside
            aria-label="Right sidebar"
            className={cn(
              "flex w-64 shrink-0 flex-col border-l border-sidebar-border bg-sidebar text-sidebar-foreground",
              motion,
            )}
          >
            <div className="flex h-11 shrink-0 items-center gap-2 border-b border-sidebar-border/60 px-3">
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                {rightTitle}
              </span>
              {rightHeaderActions}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {rightContent}
            </div>
          </aside>
        ) : null}
      </div>

      {/* Bottom Ambient Status Bar */}
      <footer className="flex h-8 shrink-0 items-center gap-1.5 border-t border-sidebar-border bg-sidebar px-1.5 text-xs text-muted-foreground">
        <ControlButton
          label={
            primaryOpen ? "Shrink primary sidebar" : "Expand primary sidebar"
          }
          aria-pressed={primaryOpen}
          className={primaryOpen ? "text-foreground" : undefined}
          onClick={() => setPrimaryOpen((open) => !open)}
        >
          <PanelLeftIcon />
        </ControlButton>
        <ControlButton
          label={
            secondaryOpen ? "Hide secondary sidebar" : "Show secondary sidebar"
          }
          aria-pressed={secondaryOpen}
          className={secondaryOpen ? "text-foreground" : undefined}
          onClick={() => setSecondaryOpen((open) => !open)}
        >
          <PanelLeftDashedIcon />
        </ControlButton>
        <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
        <span className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] text-foreground/80">
          <span className="size-1.5 rounded-full bg-success" />
          <span className="truncate">{connectionLabel}</span>
        </span>
        {projectLabel === undefined ? null : (
          <span className="hidden truncate rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] sm:inline-flex">
            {projectLabel}
          </span>
        )}
        <div className="flex-1" />
        {onOpenCommands === undefined ? null : (
          <button
            type="button"
            onClick={onOpenCommands}
            className="hidden items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
          >
            <CommandIcon className="size-3" />
            <span>Commands</span>
            <Kbd>Ctrl+K</Kbd>
          </button>
        )}
        {statusRight}
        {statusRight === undefined ? null : (
          <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
        )}
        <ControlButton
          label={rightOpen ? "Hide right sidebar" : "Show right sidebar"}
          aria-pressed={rightOpen}
          className={rightOpen ? "text-foreground" : undefined}
          onClick={() => setRightOpen((open) => !open)}
        >
          <PanelRightIcon />
        </ControlButton>
      </footer>
    </div>
  );
}
