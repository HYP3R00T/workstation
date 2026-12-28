// How much of one subscription is used, window by window: the provider's own share, and only where it has said one.
import type { SubscriptionUsage } from "@workstation/protocol";
import { ThinBar } from "@/components/ThinBar.tsx";
import { useNow } from "@/lib/use-now.ts";
import { compactTokens, useSwitchAt } from "@/state/core/machine.ts";
import { limitText, usedText, windowName } from "./usage-text.ts";

export function SubscriptionShare({
  item,
  detailed = false,
  unknown = "Known after its next answer",
}: {
  item: SubscriptionUsage;
  /** Also what Workstation spent in each window, and where work goes meanwhile. */
  detailed?: boolean;
  /** What stands there while nothing is known. */
  unknown?: string;
}) {
  const now = useNow(60_000);
  const switchAt = useSwitchAt();
  const limit = limitText(item, now);
  const known = item.windows.filter(
    (window) => window.usedPercent !== undefined || (detailed && window.tokens),
  );
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className="flex justify-between gap-3">
        <span className="font-medium">{item.name}</span>
        {limit !== undefined ? (
          <span className="text-warning">{limit}</span>
        ) : item.windows.every((window) => window.usedPercent === undefined) ? (
          <span className="text-muted-foreground">{unknown}</span>
        ) : null}
      </div>
      {known.length === 0 ? null : (
        <div
          className={
            detailed
              ? "grid gap-x-8 gap-y-2 sm:grid-cols-2"
              : "flex flex-col gap-1.5"
          }
        >
          {known.map((window) => (
            <div key={window.hours} className="flex flex-col gap-1">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">
                  {windowName(window.hours)}
                </span>
                <span className="tabular-nums">{usedText(window, now)}</span>
              </div>
              {window.usedPercent === undefined ? null : (
                <ThinBar
                  share={window.usedPercent / 100}
                  warn={window.usedPercent >= switchAt}
                />
              )}
              {detailed && window.tokens ? (
                <span className="text-muted-foreground tabular-nums">
                  {compactTokens(window.tokens)} tokens spent here
                </span>
              ) : null}
            </div>
          ))}
        </div>
      )}
      {detailed && item.standIn !== undefined ? (
        <p className="text-muted-foreground">
          {item.out === undefined ? "New work" : "Its work"} goes to{" "}
          {item.standIn} until it resets.
        </p>
      ) : null}
    </div>
  );
}
