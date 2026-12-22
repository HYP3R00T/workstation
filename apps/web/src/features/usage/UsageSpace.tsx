// Usage, its own space beside Activity: what this machine's agents have spent (UsagePage), and how the routing model's
// suggestions went. For deciding what to change, such as a cheaper model for a role, not for spending less at any cost.
import type { RoutingDecision } from "@workstation/protocol";
import { PageHeader, Section, SettingsGroup } from "@workstation/ui";
import { UsagePage } from "@/features/preferences/UsagePage.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { Subscriptions } from "./Subscriptions.tsx";

export function UsageSpace() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader trail={["Usage"]} />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
          <Subscriptions />
          <UsagePage />
          <RoutingSummary />
        </div>
      </div>
    </div>
  );
}

/** What the routing model suggested, counted by choice, when it has decided anything. */
function RoutingSummary() {
  const decisions =
    useFetched<{ decisions: RoutingDecision[] }>("/api/routing").value
      ?.decisions ?? [];
  if (decisions.length === 0) return null;
  const counts = new Map<string, number>();
  for (const decision of decisions)
    counts.set(decision.choice, (counts.get(decision.choice) ?? 0) + 1);
  const sure =
    decisions.reduce((sum, decision) => sum + decision.confidence, 0) /
    decisions.length;
  return (
    <Section
      title="Routing"
      line={`${decisions.length} suggestions from the routing model, ${Math.round(sure * 100)}% sure on average.`}
    >
      <SettingsGroup>
        <ul className="flex flex-col px-4 py-2">
          {[...counts]
            .sort((a, b) => b[1] - a[1])
            .map(([choice, count]) => (
              <li
                key={choice}
                className="flex h-8 items-center justify-between text-sm"
              >
                <span>
                  {choice === "here"
                    ? "Handle it here"
                    : choice === "ask"
                      ? "Ask you first"
                      : `Hand to ${choice.replace(/^agent:/, "")}`}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {count}
                </span>
              </li>
            ))}
        </ul>
      </SettingsGroup>
    </Section>
  );
}
