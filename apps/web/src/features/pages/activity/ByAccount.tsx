// Beside the plans: what each account spent in the chosen period. A click keeps the whole page to one, and again to all.
import { cn } from "@workstation/ui";
import { choose, filters, PERIOD_NAMES } from "./filters.ts";
import { fullName, type ThingOf } from "./things.tsx";
import type { DonePage } from "./use-work.ts";
import { shareText, tokensText } from "./words.ts";

export function ByAccount({
  done: { page },
  thingOf,
}: {
  done: DonePage;
  thingOf: ThingOf;
}) {
  const { period, account, part } = filters.use();
  const accounts = page?.choices.account ?? [];
  if (accounts.length === 0) return null;
  const all = accounts.reduce((sum, { tokens }) => sum + tokens, 0);
  return (
    <section aria-labelledby="activity-accounts">
      <h2
        id="activity-accounts"
        className="flex h-11 items-center gap-2 text-[15px] font-medium"
      >
        Tokens by account
        <span className="truncate font-normal text-[13.5px] text-muted-foreground">
          {part?.label ?? PERIOD_NAMES[period]}
        </span>
      </h2>
      <ul className="-mx-2.5">
        {accounts.map((choice) => {
          const thing = thingOf("account", choice);
          const on = account === choice.key;
          return (
            <li key={choice.key}>
              <button
                type="button"
                aria-pressed={on}
                // What nobody can say the account of is not one to choose.
                disabled={choice.key === ""}
                title={fullName(thing)}
                onClick={() => choose({ account: on ? undefined : choice.key })}
                className={cn(
                  "grid min-h-9 w-full grid-cols-[1.25rem_minmax(0,1fr)_auto_2.5rem] items-center gap-x-2.5 rounded-lg px-2.5 py-1 text-left text-sm tabular-nums outline-none enabled:hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring",
                  on && "bg-primary/10 enabled:hover:bg-primary/15",
                )}
              >
                {thing.icon("size-4.5")}
                <span className="min-w-0 truncate">
                  {thing.name}
                  {thing.beside === undefined ? null : (
                    <span className="block truncate text-[12.5px] text-muted-foreground">
                      {thing.beside}
                    </span>
                  )}
                </span>
                <span>{tokensText(choice.tokens)}</span>
                <span className="text-right text-muted-foreground">
                  {shareText(choice.tokens, all)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
