// The start of the status bar: the logo of what the agents run on, with the menu that changes it, and beside it, on
// Claude Code, the account that answers with how much of its plan is used, and a menu of its own with the limits of all. Preferences, Models & providers has the
// switch of the program too, and adds and names the accounts.
import {
  type ClaudeCodeStatus,
  claudeAccountName,
  type SubscriptionUsage,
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
import { Fragment, type ReactNode, useState } from "react";
import { AccountPlan } from "@/components/AccountPlan.tsx";
import { ThinBar } from "@/components/ThinBar.tsx";
import { ModeIcon } from "@/features/agent/models/ModeIcon.tsx";
import {
  checkPlans,
  useClaudePlans,
} from "@/features/pages/usage/ClaudePlans.tsx";
import { resetTime, windowName } from "@/features/pages/usage/usage-text.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { fullest, useSwitchAt } from "@/state/core/machine.ts";
import {
  MODES,
  notReady,
  type RunsOn,
  useClaudeAccount,
  useMode,
} from "@/state/settings/mode.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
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
  const { plans } = useClaudePlans(onClaude);
  const plan = plans.find(({ id }) => id === account)?.usage;
  const usedShare = plan === undefined ? undefined : fullest(plan);
  const switchAt = useSwitchAt();
  // Another one's plan is asked only here, on a press.
  const openAccounts = (next: boolean) => {
    setOpen(next ? "account" : undefined);
    if (next) void checkPlans(plans);
  };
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
      {onClaude && (accounts.length > 1 || plans.length > 0) ? (
        <Menu
          label={
            usedShare === undefined
              ? "Claude account"
              : `Claude account, ${percent(usedShare)} used`
          }
          shown={
            <>
              {/* The only one goes without a name until it is given one. */}
              {accounts.length > 1 || used?.name !== undefined ? (
                <span className="max-w-40 truncate max-[640px]:max-w-20">
                  {used === undefined
                    ? "Choose an account"
                    : claudeAccountName(accounts, used.id)}
                </span>
              ) : usedShare === undefined ? (
                "Plan"
              ) : null}
              {usedShare === undefined ? null : (
                <span className="w-12">
                  <ThinBar
                    share={usedShare / 100}
                    warn={usedShare >= switchAt}
                  />
                </span>
              )}
              {plan?.out === undefined ? null : (
                <span className="text-warning">At its limit</span>
              )}
            </>
          }
          open={open === "account"}
          onOpen={openAccounts}
          value={account}
          onChange={setAccount}
        >
          {accounts.map((one) => (
            <DropdownMenuRadioItem
              key={one.id}
              value={one.id}
              closeOnClick
              disabled={!one.signedIn && one.id !== account}
              className="flex-col items-stretch gap-1.5 pr-2 *:data-[slot=dropdown-menu-radio-item-indicator]:hidden"
            >
              <span className="flex items-center gap-2">
                <AccountPlan account={one} />
                <span className="truncate">
                  {claudeAccountName(accounts, one.id)}
                </span>
                {one.id === account ? <ChosenDot /> : null}
                <Aside>{one.signedIn ? undefined : "Not signed in"}</Aside>
              </span>
              <Limits usage={plans.find(({ id }) => id === one.id)?.usage} />
            </DropdownMenuRadioItem>
          ))}
        </Menu>
      ) : null}
    </>
  );
}

const percent = (share: number) => `${Math.min(100, Math.round(share))}%`;

/** What is used of each window of an account's plan, and when it is full again. */
function Limits({ usage }: { usage: SubscriptionUsage | undefined }) {
  const now = useNow(60_000);
  const switchAt = useSwitchAt();
  const known = usage?.windows.filter(
    ({ usedPercent }) => usedPercent !== undefined,
  );
  if (known === undefined || known.length === 0) return null;
  return (
    <span className="grid grid-cols-[auto_4rem_auto_auto] items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums">
      {known.map(({ hours, usedPercent = 0, resetsAt }) => (
        <Fragment key={hours}>
          <span>{windowName(hours)}</span>
          <ThinBar share={usedPercent / 100} warn={usedPercent >= switchAt} />
          <span className="text-right">{percent(usedPercent)}</span>
          <span className="text-right">
            {resetsAt === undefined ? "" : `resets ${resetTime(resetsAt, now)}`}
          </span>
        </Fragment>
      ))}
    </span>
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
      <DropdownMenuContent side="top" align="start" className="w-auto max-w-96">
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
