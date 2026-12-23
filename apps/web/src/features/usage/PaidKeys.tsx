// What paid keys cost today and this month, against the limits set in Preferences.
import { Section, SettingsGroup } from "@workstation/ui";
import { ThinBar } from "@/components/ThinBar.tsx";
import { money } from "@/features/chat/UsageChip.tsx";
import { useSpending } from "@/state/machine.ts";

export function PaidKeys() {
  const state = useSpending();
  if (state === undefined) return null;
  const { today, month, dayLimit, monthLimit } = state;
  if (month === 0 && dayLimit === undefined && monthLimit === undefined)
    return null;
  return (
    <Section
      title="Paid keys"
      info="Counted from list prices since Workstation began to count. A model without a price counts as nothing. The limits are in Preferences, Models & providers."
    >
      <SettingsGroup>
        <div className="grid gap-x-8 gap-y-3 px-4 py-3 text-xs sm:grid-cols-2">
          <Spent name="Today" spent={today} limit={dayLimit} />
          <Spent name="This month" spent={month} limit={monthLimit} />
        </div>
      </SettingsGroup>
    </Section>
  );
}

function Spent({
  name,
  spent,
  limit,
}: {
  name: string;
  spent: number;
  limit: number | undefined;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{name}</span>
        <span className="tabular-nums">
          {money(spent)}
          {limit === undefined ? "" : ` of ${money(limit)}`}
        </span>
      </div>
      {limit === undefined ? null : (
        <ThinBar
          share={Math.min(1, spent / limit)}
          warn={spent >= limit * 0.9}
        />
      )}
    </div>
  );
}
