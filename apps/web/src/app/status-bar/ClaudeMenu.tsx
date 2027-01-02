// In the status bar while Claude Code is in use: how much is used of the plan that answers, by its limit nearest full, and
// a menu with the accounts and the limits of all. Preferences, Models & providers adds and names the accounts.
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
import { Fragment, type ReactNode, useState } from "react";
import { AccountPlan } from "@/components/AccountPlan.tsx";
import {
  checkPlans,
  useClaudePlans,
} from "@/features/pages/usage/ClaudePlans.tsx";
import { resetTime, windowName } from "@/features/pages/usage/usage-text.ts";
import { LEVEL_TEXT, levelOf } from "@/lib/level.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { fullest } from "@/state/core/machine.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { useClaudeAccount, useClaudeHere } from "@/state/settings/programs.ts";
import { SEGMENT } from "./Readout.tsx";

export function ClaudeMenu() {
  const { account, setAccount } = useClaudeAccount();
  const [open, setOpen] = useState(false);
  const claudeHere = useClaudeHere();
  // Something is known of them once Claude Code answered here, so it does not show where it is only installed.
  const { plans } = useClaudePlans(claudeHere);
  const inUse = plans.length > 0;
  // Core asks the program, so only while it matters.
  const { value: status } = useFetched<ClaudeCodeStatus>(
    open || inUse ? "/api/claude-code" : undefined,
    0,
    `${account} ${open}`,
  );
  const accounts = status?.accounts ?? [];
  const plan = plans.find(({ id }) => id === account)?.usage;
  const usedShare = plan === undefined ? undefined : fullest(plan);
  // Another one's plan is asked only here, on a press.
  const openAccounts = (next: boolean) => {
    setOpen(next);
    if (next) void checkPlans(plans);
  };
  const used = accounts.find(({ id }) => id === account);
  if (!inUse) return null;
  // The only one goes without a name until it is given one.
  const name =
    used === undefined
      ? "choose an account"
      : accounts.length > 1 || used.name !== undefined
        ? claudeAccountName(accounts, used.id)
        : undefined;
  return (
    <Menu
      label={[
        "Claude plan",
        name,
        plan?.out !== undefined
          ? "at its limit"
          : usedShare === undefined
            ? undefined
            : `${percent(usedShare)} used`,
      ]
        .filter(Boolean)
        .join(", ")}
      shown={
        <>
          Plan
          {usedShare === undefined ? null : <Used share={usedShare} />}
        </>
      }
      open={open}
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
  );
}

const percent = (share: number) => `${Math.min(100, Math.round(share))}%`;

/** A share in the colour of its level. */
const Used = ({ share }: { share: number }) => (
  <span
    className={cn(
      "transition-colors duration-700",
      LEVEL_TEXT[levelOf(share)] || "text-foreground",
    )}
  >
    {percent(share)}
  </span>
);

/** What is used of each window of an account's plan, and when it is full again. */
function Limits({ usage }: { usage: SubscriptionUsage | undefined }) {
  const now = useNow(60_000);
  const known = usage?.windows.filter(
    ({ usedPercent }) => usedPercent !== undefined,
  );
  if (known === undefined || known.length === 0) return null;
  return (
    <span className="grid grid-cols-[auto_auto_1fr] items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums">
      {known.map(({ hours, usedPercent = 0, resetsAt }) => (
        <Fragment key={hours}>
          <span>{windowName(hours)}</span>
          <span className="text-right">
            <Used share={usedPercent} />
          </span>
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
        render={<DropdownMenuTrigger aria-label={label} className={SEGMENT} />}
      >
        {shown}
      </Hint>
      <DropdownMenuContent side="top" align="end" className="w-auto max-w-96">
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
