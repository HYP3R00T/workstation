// The `trace` tool: an agent looks back at what it, or another agent near it, did: the steps of a run with their times,
// tokens and sizes, what happened lately, and what went wrong. A coordinator also reads what was spent. It only reads.
import type { RecordEntry } from "@workstation/protocol";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { int, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import { showRun, showStep, took, when } from "../../../models/engine/trace.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { neededMode } from "../admin/admin-mode.ts";
import { type AdminOps, admin } from "../admin/ops.ts";
import { blockedByMode } from "../admin/tool.ts";
import { showUsage, USAGE_VIEWS } from "../admin/usage.ts";
import { studioTools } from "../studios/tool.ts";
import { showAsked, showTroubles } from "./setbacks.ts";

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

/** The conversations an agent may look at: Athena all, one in a project its project's, any other itself and its own. */
function near(ops: AdminOps, caller: number): (id: number) => boolean {
  const { store } = ops.host;
  if (caller === store.coordinatorId) return () => true;
  const { conversations, sections } = ops.host.workspace();
  const projectOf = (id: number) => {
    const found = conversations.find((item) => item.id === id);
    return (
      found?.coordinatorOf ??
      sections.find((item) => item.id === found?.sectionId)?.projectId
    );
  };
  const own = projectOf(caller);
  return (id) =>
    id === caller ||
    store.find(id)?.workerOf === caller ||
    (own !== undefined && projectOf(id) === own);
}

const showRecorded = (entry: RecordEntry): string =>
  [
    `${when(entry.at)}  ${entry.who}${entry.conversationId === undefined ? "" : ` (conversation ${entry.conversationId})`}`,
    entry.kind === "ran" ? entry.tool : `said ${entry.kind}`,
    entry.outcome,
    entry.asked === undefined ? undefined : `asked by ${entry.asked}`,
    entry.yes?.text === undefined
      ? undefined
      : `after the person's yes: ${entry.yes.text.split("\n")[0]}`,
  ]
    .filter((part) => part !== undefined)
    .join("  ") +
  `\n    ${entry.text.slice(0, 600).replaceAll("\n", "\n    ")}`;

const traceTool = defineTool({
  name: "trace",
  deferred: true,
  description:
    'Look back at what agents did, to find out why something was slow, costly or wrong. "runs": the newest runs of a conversation, yours unless you name one. "run": every step of one run with its time, tokens and result size; the newest unless you give its id. "activity": what ended lately, in your project. "errors": what failed or was stopped lately, in answers, in Workstation and in studios. "record": the commands and tools that ran in your project, who asked, and what the person agreed to; search it with `query`. "failed": the steps that failed, were refused or cut off, also those of helpers inside Claude Code: what was tried, why it did not work, and what worked next. "refused": only those something held back, such as the fence, a switch, a hook or the person\'s no. "asked": every question put to the person: its reasons and options, the answer, their note, and how long it took. "usage", only for a coordinator: how this Workstation spends tokens, from the conversations\' own records, as `view` says: totals per model and tool, per project, the conversations that spent most, or per day. Use it to answer the owner\'s questions and to recommend changes (a cheaper model for a role, a shorter context); change settings only within Admin mode, and only when the owner agrees.',
  parameters: obj({
    action: oneOf([
      "runs",
      "run",
      "activity",
      "errors",
      "record",
      "failed",
      "refused",
      "asked",
      "usage",
    ]),
    conversation: opt(int({ description: "runs, run: another conversation." })),
    id: opt(int({ description: "run: its id from runs." })),
    query: opt(
      str({ description: "record, failed, refused, asked: words to find." }),
    ),
    before: opt(
      int({
        description:
          "failed, refused, asked: only those older than this one, by its number.",
      }),
    ),
    count: opt(int({ description: "How many, 1 to 50. Default 10." })),
    view: opt(
      oneOf([...USAGE_VIEWS], {
        description: "usage: what to show; summary without it.",
      }),
    ),
  }),
  outputLimits: { retain: "head" },
  replay: "safe",
  execute: async (args, api, context) => {
    const ops = admin.ops;
    if (ops === undefined) return refusal("Workstation is not ready.");
    const caller = Number(api.conversationId);
    const may = near(ops, caller);
    const count = Math.min(50, Math.max(1, args.count ?? 10));
    const id = args.conversation ?? caller;
    const { traces, answerLog, workspace } = {
      traces: ops.host.traces,
      answerLog: ops.host.answerLog,
      workspace: () => ops.host.workspace(),
    };
    if (!may(id)) return refusal("That conversation is not in your project.");
    try {
      switch (args.action) {
        case "runs":
          return text(
            (await traces.runs(id, count))
              .toReversed()
              .map(showRun)
              .join("\n") || "No runs yet.",
          );
        case "run": {
          const run = await traces.run(id, { entry: args.id });
          return text(
            [
              showRun(run),
              ...run.steps.map((step) => showStep(step, run.at)),
            ].join("\n"),
          );
        }
        case "usage": {
          const scope = ops.scopeOf(caller);
          const coordinates =
            scope?.kind === "global" ||
            ops.host.store.find(caller)?.coordinatorOf !== undefined;
          if (scope === undefined || !coordinates)
            return refusal("Only a coordinator reads what was spent.");
          const blocked =
            scope.kind === "global"
              ? await blockedByMode(
                  neededMode("trace", args),
                  ops,
                  api,
                  context,
                )
              : undefined;
          if (blocked !== undefined) return blocked;
          return text(
            await showUsage(
              { view: args.view ?? "summary", limit: args.count ?? 20 },
              { workspace: workspace(), scope, caller },
              ops,
            ),
          );
        }
        case "record":
          return text(
            ops.host.env.record
              .find({
                query: args.query,
                count,
                ...(caller === ops.host.store.coordinatorId ? {} : { in: may }),
              })
              .entries.map(showRecorded)
              .join("\n") || "Nothing found.",
          );
        case "failed":
        case "refused":
        case "asked": {
          const { record } = ops.host.env;
          const { query, before } = args;
          const look = { query, before, count, in: may };
          return text(
            args.action === "asked"
              ? showAsked(record, look)
              : showTroubles(record, args.action, look),
          );
        }
        case "activity":
        case "errors": {
          const events = (answerLog.activity?.list(500) ?? [])
            .filter(
              (event) =>
                (event.conversationId === undefined
                  ? args.action === "activity"
                  : may(event.conversationId)) &&
                (args.action === "activity" ||
                  event.outcome === "failed" ||
                  event.outcome === "stopped"),
            )
            .slice(0, count)
            .map(
              (event) =>
                `${when(event.at)}  ${event.conversationId === undefined ? event.kind : `conversation ${event.conversationId}`}  "${event.title}"  ${event.outcome ?? ""} ${took(event.ms)}${event.tokens === undefined ? "" : ` ${event.tokens} tokens`}${event.text === undefined ? "" : `\n    ${event.text}`}`,
            );
          if (args.action === "activity")
            return text(events.join("\n") || "Nothing yet.");
          const own = ops.host.env.record
            .warnings()
            .filter(
              (report) =>
                report.conversationId === undefined ||
                may(report.conversationId),
            )
            .slice(0, count)
            .map(
              (report) =>
                `${when(report.at)}  ${report.kind}${report.extension === undefined ? "" : ` in ${report.extension}`}: ${report.message.slice(0, 500)}`,
            );
          const host = studioTools.host;
          const studios = (host?.list().studios ?? []).flatMap((studio) =>
            (host?.problems(studio.id) ?? [])
              .slice(0, 3)
              .map(
                (problem) =>
                  `${when(problem.at)}  studio ${studio.id}: ${problem.message}`,
              ),
          );
          return text(
            [
              ...(events.length === 0 ? [] : ["Answers:", ...events]),
              ...(own.length === 0 ? [] : ["Workstation:", ...own]),
              ...(studios.length === 0 ? [] : ["Studios:", ...studios]),
            ].join("\n") || "Nothing failed.",
          );
        }
      }
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});

export function traceGroup(): ToolGroupEntry {
  return {
    id: "trace",
    name: "Looking back",
    description: "See what a run did, step by step, and what failed lately.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: traceTool.name,
        label: "Trace",
        description:
          "Read the steps of a run, recent activity and errors, and, for a coordinator, what was spent.",
        enabledByDefault: true,
        card: {
          use: "Something was slow, costly or failed, and you want to know why.",
          avoid: "Finding what was said in an earlier conversation.",
          with: ["agent"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-trace",
      tools: [traceTool],
    }),
    registrations: [traceTool],
  };
}
