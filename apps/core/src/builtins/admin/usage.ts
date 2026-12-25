// What the conversations have spent, as `trace` shows it to a coordinator.

import type { Usage } from "@workstation/protocol";
import type { AdminOps } from "./ops.ts";
import type { Where } from "./scope.ts";

const fmtTokens = (value: number): string =>
  value >= 1_000_000
    ? `${(value / 1_000_000).toFixed(1)}M`
    : value >= 1000
      ? `${Math.round(value / 1000)}K`
      : String(value);

const fmtCost = (value: number): string =>
  value === 0 ? "$0" : value < 0.01 ? "<$0.01" : `$${value.toFixed(2)}`;

const fmtUsage = (usage: Usage): string =>
  `${fmtTokens(usage.totalTokens)} tokens (in ${fmtTokens(usage.input)}, out ${fmtTokens(usage.output)}, cache read ${fmtTokens(usage.cacheRead)}, cache write ${fmtTokens(usage.cacheWrite)}), ${fmtCost(usage.cost)}`;

export const USAGE_VIEWS = [
  "summary",
  "projects",
  "conversations",
  "days",
] as const;

export async function showUsage(
  args: { view: (typeof USAGE_VIEWS)[number]; limit?: number | undefined },
  w: Where,
  ops: AdminOps,
): Promise<string> {
  const limit = args.limit ?? 20;
  const usage = await ops.host.usage.usageBreakdown();
  const inScope = (projectId: string | undefined) =>
    w.scope.kind === "global" || projectId === w.scope.projectId;
  if (args.view === "summary") {
    if (w.scope.kind === "project") {
      const mine = w.scope.projectId;
      const own = usage.projects.find((item) => item.projectId === mine);
      return own === undefined
        ? "This project has spent nothing yet."
        : `This project: ${fmtUsage(own.usage)} over ${own.conversations} conversations.`;
    }
    const models = Object.entries(usage.summary.models)
      .sort(
        (a, b) => b[1].cost - a[1].cost || b[1].totalTokens - a[1].totalTokens,
      )
      .slice(0, limit)
      .map(([name, item]) => `  ${name}: ${fmtUsage(item)}`)
      .join("\n");
    const tools = Object.entries(usage.summary.tools)
      .sort((a, b) => b[1].totalTokens - a[1].totalTokens)
      .slice(0, limit)
      .map(([name, item]) => `  ${name}: ${fmtUsage(item)}`)
      .join("\n");
    return `Total: ${fmtUsage(usage.summary.total)}\nBy model:\n${models || "  none"}\nBy tool (tokens of the answers that called it):\n${tools || "  none"}`;
  }
  if (args.view === "projects")
    return (
      usage.projects
        .filter((item) => inScope(item.projectId))
        .slice(0, limit)
        .map(
          (item) =>
            `${item.name}${item.deleted === true ? " (deleted conversations)" : ""}: ${fmtUsage(item.usage)}, ${item.conversations} conversations`,
        )
        .join("\n") || "Nothing spent yet."
    );
  if (args.view === "conversations")
    return (
      usage.conversations
        .filter((item) => inScope(item.projectId))
        .slice(0, limit)
        .map(
          (item) =>
            `${item.id}  ${item.title}: ${fmtUsage(item.usage)}; models: ${Object.keys(item.models).join(", ")}`,
        )
        .join("\n") || "Nothing spent yet."
    );
  if (w.scope.kind === "project")
    throw new Error("Daily totals are for the whole machine.");
  const days = (await ops.usageDays?.(limit)) ?? [];
  return (
    days
      .map(
        (day) =>
          `${day.date}: ${day.tokens === undefined ? "not counted" : `${fmtTokens(day.tokens)} tokens, ${fmtCost(day.cost ?? 0)}`}`,
      )
      .join("\n") || "No days counted yet."
  );
}
