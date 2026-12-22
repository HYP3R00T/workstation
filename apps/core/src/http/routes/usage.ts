// What happened and what it cost: the activity log, tokens and subscriptions.
import type { Api } from "../router.ts";

export function usageRoutes({ on, options }: Api): void {
  const { conversation, providers } = options;
  on("GET", "/api/activity", (c) => ({
    events: conversation.runs.activityLog?.list(c.count("count", 1000)) ?? [],
  }));
  on("GET", "/api/usage", () => conversation.usage.usage());
  on("GET", "/api/usage/breakdown", () => conversation.usage.usageBreakdown());
  on("GET", "/api/usage/subscriptions", async () => ({
    subscriptions: await options.subscriptions.list(
      (await providers.state()).providers
        .filter((provider) => provider.connected === "oauth")
        .map((provider) => provider.id),
    ),
  }));
  on("GET", "/api/usage/days", async (c) => ({
    days: (await options.usageDays?.list(c.count("count", 366))) ?? [],
  }));
}
