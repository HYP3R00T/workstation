// The start of the status bar: the logo of what the agents run on, with the menu that changes it, and beside it, with
// several Claude accounts, the one that answers and a menu of its own. Preferences, Models & providers has the
// switch of the program too, and adds and names the accounts.
import {
  type ClaudeCodeStatus,
  claudeAccountName,
} from "@workstation/protocol";
import {
  ChosenDot,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  ErrorLine,
  Hint,
} from "@workstation/ui";
import { ChevronUpIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AccountPlan } from "@/components/AccountPlan.tsx";
import { ModeIcon } from "@/features/models/ModeIcon.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import {
  MODES,
  notReady,
  type RunsOn,
  useClaudeAccount,
  useMode,
} from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { SEGMENT } from "./Readout.tsx";

export function ModeMenu() {
  const { mode, setMode } = useMode();
  const { account, setAccount } = useClaudeAccount();
  const [open, setOpen] = useState<"mode" | "account">();
  const onClaude = mode === "claude-code";
  // Core asks the program, so only while it matters.
  const { value: status } = useFetched<ClaudeCodeStatus>(
    open !== undefined || onClaude ? "/api/claude-code" : undefined,
    0,
    `${account} ${open}`,
  );
  const accounts = status?.accounts ?? [];
  const used = accounts.find(({ id }) => id === account);
  const now = MODES.find(({ value }) => value === mode);
  if (now === undefined) return null;
  return (
    <>
      <Menu
        label={`Agents run on ${now.label}`}
        shown={<ModeIcon mode={mode} />}
        open={open === "mode"}
        onOpen={(next) => setOpen(next ? "mode" : undefined)}
        value={mode}
        onChange={(next) => setMode(next as RunsOn)}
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
              <Aside>{problem}</Aside>
            </DropdownMenuRadioItem>
          );
        })}
      </Menu>
      {/* With one account it goes without saying. */}
      {onClaude && accounts.length > 1 ? (
        <Menu
          label="Claude account"
          shown={
            <span className="max-w-40 truncate max-[640px]:max-w-20">
              {used === undefined
                ? "Choose an account"
                : claudeAccountName(accounts, used.id)}
            </span>
          }
          open={open === "account"}
          onOpen={(next) => setOpen(next ? "account" : undefined)}
          value={account}
          onChange={setAccount}
        >
          {accounts.map((one) => (
            <DropdownMenuRadioItem
              key={one.id}
              value={one.id}
              closeOnClick
              disabled={!one.signedIn && one.id !== account}
              className="pr-2 *:data-[slot=dropdown-menu-radio-item-indicator]:hidden"
            >
              <AccountPlan account={one} />
              <span className="truncate">
                {claudeAccountName(accounts, one.id)}
              </span>
              {one.id === account ? <ChosenDot /> : null}
              <Aside>{one.signedIn ? undefined : "Not signed in"}</Aside>
            </DropdownMenuRadioItem>
          ))}
        </Menu>
      ) : null}
    </>
  );
}

/** At the right edge of a row, so it lines up in all of them. */
const Aside = ({ children }: { children: ReactNode }) =>
  children === undefined ? null : (
    <span className="ml-auto shrink-0 pl-4 font-normal text-muted-foreground text-xs">
      {children}
    </span>
  );

/** One choice in the status bar: what is chosen now, and the menu of the others. */
function Menu({
  label,
  shown,
  open,
  onOpen,
  value,
  onChange,
  children,
}: {
  label: string;
  shown: ReactNode;
  open: boolean;
  onOpen: (open: boolean) => void;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const { error } = usePreferences();
  return (
    <DropdownMenu open={open} onOpenChange={onOpen}>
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
        {shown}
        <ChevronUpIcon className="size-3 opacity-60" />
      </Hint>
      <DropdownMenuContent side="top" align="start" className="w-auto max-w-80">
        <DropdownMenuRadioGroup
          aria-label={label}
          value={value}
          onValueChange={onChange}
        >
          {children}
        </DropdownMenuRadioGroup>
        {error === undefined ? null : (
          <ErrorLine className="px-2 py-1">{error}</ErrorLine>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
