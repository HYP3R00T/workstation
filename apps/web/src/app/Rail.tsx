// The rail: icons only, 52px. Home with the count of what needs you, Studios, and Preferences at the bottom. The other
// pages open from where they matter: the status bar, Home and the palette.
import { cn, Hint } from "@workstation/ui";
import { HomeIcon, LayoutGridIcon, SettingsIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { prepareFrame } from "@/features/apps/studios/spare-frame.ts";
import { readPreferences } from "@/features/settings/preferences/pages-ahead.ts";
import { ahead } from "@/lib/read-ahead.ts";
import { useShell } from "@/state/window/shell.ts";

export function Rail({
  needsYou,
}: {
  /** What needs the owner. */
  needsYou: number;
}) {
  const shell = useShell();
  const homeKey = useShortcut("view.showHome");
  const studiosKey = useShortcut("view.showStudios");
  const preferencesKey = useShortcut("preferences.open");
  return (
    <nav
      aria-label="Areas"
      className="flex w-[52px] shrink-0 flex-col items-center gap-1 py-1.5 max-sm:h-13 max-sm:w-full max-sm:flex-row max-sm:justify-around max-sm:px-1 max-sm:py-0"
    >
      <RailButton
        label="Home"
        shortcut={homeKey}
        active={shell.activity === "home"}
        badge={needsYou}
        onClick={() => shell.selectActivity("home")}
      >
        <HomeIcon />
      </RailButton>
      <RailButton
        label="Studios"
        shortcut={studiosKey}
        active={shell.activity === "studios"}
        load={prepareFrame}
        onClick={() => shell.selectActivity("studios")}
      >
        <LayoutGridIcon />
      </RailButton>
      <div className="flex-1 max-sm:hidden" />
      <RailButton
        label="Preferences"
        shortcut={preferencesKey}
        active={shell.activity === "preferences"}
        load={() => readPreferences("providers")}
        onClick={() => shell.openPreferences()}
      >
        <SettingsIcon />
      </RailButton>
    </nav>
  );
}

function RailButton({
  label,
  shortcut,
  active,
  badge = 0,
  load = () => {},
  onClick,
  children,
}: {
  label: string;
  shortcut: string | undefined;
  active: boolean;
  /** How many things there need the owner. */
  badge?: number;
  /** Reads what the page shows, while the pointer rests here. */
  load?: () => void;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Hint
      label={label}
      side="right"
      shortcut={shortcut}
      render={
        <button
          type="button"
          aria-label={badge === 0 ? label : `${label}, ${badge} need you`}
          aria-pressed={active}
          onClick={onClick}
          {...ahead(load)}
          className={cn(
            "relative grid size-9 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-(--motion-duration) hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-[18px]",
            active && "bg-foreground/10 text-foreground",
          )}
        />
      }
    >
      {children}
      {badge === 0 ? null : (
        <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-warning px-1 text-[10px] font-semibold text-background tabular-nums">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </Hint>
  );
}
