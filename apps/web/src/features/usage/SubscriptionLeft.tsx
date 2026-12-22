// What is left of one subscription, window by window: the provider's own share, and only where it has said one.
import type { SubscriptionUsage } from "@workstation/protocol";
import { ThinBar } from "@/components/ThinBar.tsx";
import { useNow } from "@/lib/use-now.ts";
import { useSwitchAt } from "@/state/machine.ts";
import { leftText, limitText, windowName } from "./usage-text.ts";

export function SubscriptionLeft({ item }: { item: SubscriptionUsage }) {
  const now = useNow(60_000);
  const switchAt = useSwitchAt();
  const limit = limitText(item, now);
  const known = item.windows.filter(
    (window) => window.usedPercent !== undefined,
  );
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className="flex justify-between gap-3">
        <span className="font-medium">{item.name}</span>
        {limit !== undefined ? (
          <span className="text-warning">{limit}</span>
        ) : known.length === 0 ? (
          <span className="text-muted-foreground">
            Known after its next answer
          </span>
        ) : null}
      </div>
      {known.map((window) => (
        <div key={window.hours} className="flex flex-col gap-1">
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">
              {windowName(window.hours)}
            </span>
            <span className="tabular-nums">{leftText(window, now)}</span>
          </div>
          <ThinBar
            share={1 - (window.usedPercent ?? 0) / 100}
            warn={(window.usedPercent ?? 0) >= switchAt}
          />
        </div>
      ))}
    </div>
  );
}
