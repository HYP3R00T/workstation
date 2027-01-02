// What happened and what it cost: the activity log, tokens and subscriptions.

import { GoOnSpending, WorkFilter } from "@workstation/protocol";
import type { Api } from "../router.ts";
import { parse } from "../wire.ts";

export function usageRoutes({ on, options }: Api): void {
  const { conversation, providers } = options;
  on("GET", "/api/activity", (c) => ({
    events: conversation.answerLog.activity?.list(c.count("count", 1000)) ?? [],
  }));
  on("GET", "/api/record", (c) =>
    conversation.env.record.find({
      query: c.query("q"),
      before: Number(c.query("before")) || undefined,
      count: c.count("count", 200),
    }),
  );
  const filter = ({ url }: { url: URL }) =>
    parse(WorkFilter, Object.fromEntries(url.searchParams));
  on("GET", "/api/work", (c) => conversation.workDone.page(filter(c)));
  on("GET", "/api/work/answers", (c) =>
    conversation.workDone.answers(filter(c)),
  );
  on("GET", "/api/work/answers/:id", (c, id) =>
    conversation.workDone.steps(Number(id) || 0, c.count("count", 1000)),
  );
  on("GET", "/api/work/inside", (c) => conversation.workDone.inside(filter(c)));
  on("GET", "/api/work/apart", (c) => conversation.workDone.apart(filter(c)));
  on("GET", "/api/work/live", () => conversation.workDone.live());
  on("GET", "/api/usage", () => conversation.usage.usage());
  on("GET", "/api/usage/breakdown", () => conversation.usage.usageBreakdown());
  on("GET", "/api/usage/projects", (c) => ({
    tokens: conversation.env.record.answers.spentSince(
      Number(c.query("since")) || 0,
    ),
  }));
  on("GET", "/api/usage/subscriptions", async () => ({
    subscriptions: await options.subscriptions.list(
      (await providers.state()).providers
        .filter(
          ({ connected, program }) =>
            connected === "oauth" || program !== undefined,
        )
        .map((provider) => provider.id),
    ),
  }));
  on("GET", "/api/usage/spending", () => options.spending.state());
  on("POST", "/api/spending/go-on", async (c) => {
    await conversation.spending.goOn((await c.body(GoOnSpending)).id);
    return {};
  });
  on("GET", "/api/usage/days", async (c) => ({
    days: (await options.usageDays?.list(c.count("count", 366))) ?? [],
  }));
}
