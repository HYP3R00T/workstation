// The status bar's first icon: the logo of what the agents run on, and the menu that changes it and, with several, the
// Claude account. The same setting has its switch at the top of Preferences, Models & providers.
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
  Hint,
} from "@workstation/ui";
import { ChevronUpIcon } from "lucide-react";
import { useState } from "react";
import { ModeIcon } from "@/features/models/ModeIcon.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import {
  accountName,
  MODES,
  notReady,
  useClaudeAccount,
  useMode,
} from "@/state/mode.ts";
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
    open || onClaude ? "/api/claude-code" : undefined,
    0,
    `${account} ${open}`,
  );
  const accounts = status?.accounts ?? [];
  // With one account it goes without saying.
  const used =
    onClaude && accounts.length > 1
      ? accounts.find(({ id }) => id === account)
      : undefined;
  const as = used === undefined ? undefined : accountName(used);
  const now = MODES.find(({ value }) => value === mode);
  if (now === undefined) return null;
  const label = `Agents run on ${now.label}${as === undefined ? "" : `, as ${as}`}`;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Hint
        label={label}
        disabled={open}
        render={
          <DropdownMenuTrigger
            aria-label={label}
            className={cn(SEGMENT, "text-foreground")}
          />
        }
      >
        <ModeIcon mode={mode} />
        {as === undefined ? null : (
          <span className="max-w-32 truncate max-[640px]:hidden">{as}</span>
        )}
        <ChevronUpIcon className="size-3 opacity-60" />
      </Hint>
      <DropdownMenuContent side="top" align="start" className="w-auto max-w-64">
        <DropdownMenuRadioGroup
          aria-label="Agents run on"
          value={mode}
          onValueChange={setMode}
        >
          {MODES.map(({ value, label }) => {
            const problem = notReady(value, status);
            return (
              <DropdownMenuRadioItem
                key={value}
                value={value}
                closeOnClick
                disabled={value !== mode && problem === "Not found"}
              >
                <ModeIcon mode={value} />
                {label}
                {problem === undefined ? null : (
                  <span className="text-xs text-muted-foreground">
                    {problem}
                  </span>
                )}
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
                {accounts.map(
                  ({ id, name, account: address, plan, signedIn }) => (
                    <DropdownMenuRadioItem
                      key={id}
                      value={id}
                      closeOnClick
                      disabled={!signedIn && id !== account}
                    >
                      <span className="truncate">
                        {accountName({ id, name, account: address })}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {signedIn ? plan : "Not signed in"}
                      </span>
                    </DropdownMenuRadioItem>
                  ),
                )}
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
