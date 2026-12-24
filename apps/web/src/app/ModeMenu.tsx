// The status bar's first word: what the agents run on, and the menu that changes it. The same setting has its switch at
// the top of Preferences, About.
import type { ClaudeCodeStatus } from "@workstation/protocol";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  ErrorLine,
} from "@workstation/ui";
import { useState } from "react";
import { useFetched } from "@/lib/use-fetched.ts";
import { MODES, notReady, useMode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { SEGMENT } from "./Readout.tsx";

export function ModeMenu() {
  const preferences = usePreferences();
  const { mode, setMode } = useMode();
  const [open, setOpen] = useState(false);
  // Core asks the program, so only while it matters.
  const { value: status } = useFetched<ClaudeCodeStatus>(
    open ? "/api/claude-code" : undefined,
  );
  const now = MODES.find(({ value }) => value === mode);
  if (now === undefined) return null;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={`Agents run on ${now.label}`}
        className={cn(SEGMENT, "text-foreground")}
      >
        <now.Icon className="size-3" />
        {now.label}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuRadioGroup
          aria-label="Agents run on"
          value={mode}
          onValueChange={setMode}
        >
          {MODES.map(({ value, label, soon, Icon }) => {
            const problem = notReady(value, status);
            return (
              <DropdownMenuRadioItem
                key={value}
                value={value}
                closeOnClick
                disabled={soon || (value !== mode && problem === "Not found")}
              >
                <Icon />
                {label}
                <span className="text-xs text-muted-foreground">
                  {soon ? "Coming soon" : problem}
                </span>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        {preferences.error === undefined ? null : (
          <ErrorLine className="px-2 py-1">{preferences.error}</ErrorLine>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
