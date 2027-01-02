// The accounts in the model menu, where the provider in use has several: one row with the name of the one that answers,
// which unfolds into all of them with how much of each plan is used.
import { ChosenDot, cn } from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { LEVEL_TEXT, levelOf } from "@/lib/level.ts";
import type { Account } from "./accounts.ts";
import { useProviderModels } from "./model-names.ts";

export function AccountRow({
  accounts,
  modelId,
}: {
  accounts: readonly Account[];
  /** The model that the chosen account goes on with. */
  modelId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1 flex flex-col border-border/60 border-t pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
      >
        <span className="flex-1">Account</span>
        {open ? null : (
          <span className="max-w-36 truncate text-muted-foreground text-xs">
            {accounts.find(({ chosen }) => chosen)?.name}
          </span>
        )}
        <ChevronRightIcon
          className={cn(
            "size-3.5 text-muted-foreground transition-transform duration-200",
            open && "rotate-90",
          )}
        />
      </button>
      {open
        ? accounts.map((account) => (
            <OneAccount key={account.id} account={account} modelId={modelId} />
          ))
        : null}
    </div>
  );
}

function OneAccount({
  account: { name, provider, chosen, used, choose },
  modelId,
}: {
  account: Account;
  modelId: string;
}) {
  const models = useProviderModels(provider);
  const lacks =
    models !== undefined &&
    models.length > 0 &&
    !models.some(({ id }) => id === modelId);
  return (
    <button
      type="button"
      aria-pressed={chosen}
      disabled={lacks && !chosen}
      onClick={() => {
        if (!chosen) choose();
      }}
      className={cn(
        "flex h-7 shrink-0 items-center gap-1 rounded-md pr-2 pl-5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-50",
        chosen ? "font-medium" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <span className="truncate">{name}</span>
      {chosen ? <ChosenDot /> : null}
      {lacks ? (
        <Aside>Not with this model</Aside>
      ) : used === undefined ? null : (
        <Aside className={LEVEL_TEXT[levelOf(used)]}>
          {Math.min(100, Math.round(used))}% used
        </Aside>
      )}
    </button>
  );
}

const Aside = ({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) => (
  <span
    className={cn(
      "ml-auto shrink-0 pl-4 font-normal text-muted-foreground text-xs tabular-nums",
      className,
    )}
  >
    {children}
  </span>
);
