// How much of each subscription is used: the plan's own share where the provider says it, and always the tokens
// Workstation spent, which leave out other apps on the same plan.
import type { SubscriptionUsage } from "@workstation/protocol";
import { cn, Section, SettingsGroup } from "@workstation/ui";
import { shortCount } from "@/features/chat/UsageChip.tsx";
import {
  useSubscriptions,
  useSwitchAt,
} from "@/features/machines/use-machine.ts";

const when = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const windowName = (hours: number) =>
  hours === 168
    ? "7 days"
    : hours > 48
      ? `${Math.round(hours / 24)} days`
      : `${hours} hours`;

export function Subscriptions() {
  const items = useSubscriptions();
  if (items.length === 0) return null;
  return (
    <Section
      title="Subscriptions"
      info="The percentage is the provider's own, for every app on the plan, and appears once it has answered. Tokens are what Workstation spent. When one runs out, work moves to another signed-in subscription until it resets; Preferences, Models & providers says from what share new work already moves."
    >
      <SettingsGroup>
        {items.map((item) => (
          <div
            key={item.provider}
            className="flex flex-col gap-2 px-4 py-3 text-sm"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>{item.name}</span>
              {item.out === undefined ? null : (
                <span className="text-warning text-xs">
                  {item.out.known
                    ? `At its limit until ${when(item.out.until)}`
                    : `At its limit, next try ${when(item.out.until)}`}
                </span>
              )}
            </div>
            {item.windows.every(
              (window) => window.usedPercent === undefined && !window.tokens,
            ) ? (
              <p className="text-muted-foreground text-xs">
                The share used shows after its next answer.
              </p>
            ) : (
              <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
                {item.windows.map((window) => (
                  <Meter key={window.hours} window={window} />
                ))}
              </div>
            )}
            {item.standIn === undefined ? null : (
              <p className="text-muted-foreground text-xs">
                {item.out === undefined ? "New work" : "Its work"} goes to{" "}
                {item.standIn} until it resets.
              </p>
            )}
          </div>
        ))}
      </SettingsGroup>
    </Section>
  );
}

function Meter({ window }: { window: SubscriptionUsage["windows"][number] }) {
  const { usedPercent, resetsAt, tokens } = window;
  const switchAt = useSwitchAt();
  return (
    <div className="flex flex-col gap-1 text-xs">
      <div className="flex justify-between gap-3">
        <span>{windowName(window.hours)}</span>
        <span className="text-muted-foreground tabular-nums">
          {usedPercent === undefined ? "" : `${Math.round(usedPercent)}% used`}
        </span>
      </div>
      {usedPercent === undefined ? null : (
        <div className="h-1 overflow-hidden rounded-full bg-foreground/[0.06]">
          <div
            className={cn(
              "h-full rounded-full",
              usedPercent >= switchAt ? "bg-warning" : "bg-primary",
            )}
            style={{ width: `${Math.min(100, usedPercent)}%` }}
          />
        </div>
      )}
      <span className="text-muted-foreground tabular-nums">
        {tokens === undefined ? "" : `${shortCount(tokens)} tokens here`}
        {tokens === undefined || resetsAt === undefined ? "" : " · "}
        {resetsAt === undefined ? "" : `resets ${when(resetsAt)}`}
      </span>
    </div>
  );
}
