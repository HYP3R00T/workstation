// The status bar's first word: what the agents run on, and the menu that changes it and, with several, the Claude account. The same setting has its switch at
// the top of Preferences, About.
import type { ClaudeCodeStatus } from "@workstation/protocol";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ErrorLine,
} from "@workstation/ui";
import { useState } from "react";
import { useFetched } from "@/lib/use-fetched.ts";
import { MODES, notReady, useClaudeAccount, useMode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { SEGMENT } from "./Readout.tsx";

export function ModeMenu() {
  const preferences = usePreferences();
  const { mode, setMode } = useMode();
  const { account, setAccount } = useClaudeAccount();
  const [open, setOpen] = useState(false);
  const onClaude = mode === "claude-code";
  // Core asks the program, so only while it matters.
  const { value: status } = useFetched<ClaudeCodeStatus>(
    open || (onClaude && account !== "") ? "/api/claude-code" : undefined,
    0,
    `${account} ${open}`,
  );
  const accounts = status?.accounts ?? [];
  // The owner's own goes without saying.
  const other =
    onClaude && account !== ""
      ? accounts.find(({ id }) => id === account)?.account
      : undefined;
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
        {other === undefined ? null : (
          <span className="max-w-32 truncate text-muted-foreground">
            {other}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64">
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
        {onClaude && accounts.length > 1 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Claude account</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                aria-label="Claude account"
                value={account}
                onValueChange={setAccount}
              >
                {accounts.map(({ id, account: name, plan, signedIn }) => (
                  <DropdownMenuRadioItem
                    key={id}
                    value={id}
                    closeOnClick
                    disabled={!signedIn && id !== account}
                  >
                    <span className="truncate">{name ?? "New account"}</span>
                    <span className="text-xs text-muted-foreground">
                      {signedIn ? plan : "Not signed in"}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
        {preferences.error === undefined ? null : (
          <ErrorLine className="px-2 py-1">{preferences.error}</ErrorLine>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
