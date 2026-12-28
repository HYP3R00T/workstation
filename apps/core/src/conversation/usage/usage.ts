// What the conversations have spent, in total and by project.
import type {
  Usage,
  UsageBreakdown,
  UsageSummary,
} from "@workstation/protocol";
import { type ConversationId, UsageDoc } from "../../models/engine/durable.ts";
import {
  addUsage,
  subtractUsage,
  toUsage,
  ZERO_USAGE,
} from "../../models/engine/mapping.ts";
import { context, HostPart } from "../host/part.ts";
import { outcomeRollup } from "../workers/work.ts";
import { projectOf, titleOf } from "../workspace/workspace.ts";

export class UsageTotals extends HostPart {
  /** The store's spend by project, and the conversations that spent most. */
  async usageBreakdown(): Promise<UsageBreakdown> {
    const state = this.store.state;
    const outcomes = outcomeRollup(state.work ?? [], Date.now());
    const summary = await this.usage();
    const projects = new Map<
      string,
      { usage: Usage; conversations: number; name: string }
    >();
    const conversations: UsageBreakdown["conversations"] = [];
    const NONE = "";
    for (const stored of state.conversations) {
      const spent = toUsage(
        await this.env.harness.snapshot(
          UsageDoc,
          stored.id as ConversationId,
          context,
        ),
      );
      if (spent === undefined) continue;
      const project = projectOf(state, stored).project;
      const key = project?.id ?? NONE;
      const row = projects.get(key) ?? {
        usage: ZERO_USAGE,
        conversations: 0,
        name: project?.name ?? "No project",
      };
      projects.set(key, {
        ...row,
        usage: addUsage(row.usage, spent.total),
        conversations: row.conversations + 1,
      });
      conversations.push({
        id: stored.id,
        title:
          stored.id === state.coordinator
            ? (state.profile?.name ?? stored.title)
            : titleOf(stored),
        ...(project === undefined ? {} : { projectId: project.id }),
        usage: spent.total,
        models: spent.models,
      });
    }
    const rows: UsageBreakdown["projects"] = [...projects.entries()].map(
      ([id, row]) => ({
        ...(id === NONE ? {} : { projectId: id }),
        name: row.name,
        conversations: row.conversations,
        usage: row.usage,
      }),
    );
    // What the store spent beyond the conversations still here: deleted ones.
    const listed = rows.reduce(
      (sum, row) => addUsage(sum, row.usage),
      ZERO_USAGE,
    );
    const gone = subtractUsage(summary.total, listed);
    if (gone.totalTokens > 0 || gone.cost > 0)
      rows.push({
        name: "Deleted conversations",
        deleted: true,
        conversations: 0,
        usage: gone,
      });
    const weight = (usage: Usage) => usage.cost * 1e9 + usage.totalTokens;
    rows.sort((a, b) => weight(b.usage) - weight(a.usage));
    conversations.sort((a, b) => weight(b.usage) - weight(a.usage));
    return {
      summary,
      ...(outcomes.length === 0 ? {} : { outcomes }),
      projects: rows,
      conversations: conversations.slice(0, 25),
    };
  }

  /** What every conversation in the store has spent, deleted ones included. */
  async usage(): Promise<UsageSummary> {
    return (
      toUsage(await this.env.harness.usage(context)) ?? {
        total: ZERO_USAGE,
        models: {},
        tools: {},
      }
    );
  }
}
