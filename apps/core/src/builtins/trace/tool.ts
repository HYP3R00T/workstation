// The `trace` tool: an agent looks back at what it, or another agent near it, did: the steps of a run with their times,
// tokens and sizes, what happened lately, and what went wrong. It only reads.
import type { RecordEntry } from "@workstation/protocol";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../engine/durable.ts";
import { int, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { showRun, showStep, took, when } from "../../engine/trace.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { type AdminOps, admin } from "../admin/ops.ts";
import { studioTools } from "../studios/tool.ts";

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
    'Look back at what agents did, to find out why something was slow, costly or wrong. "runs": the newest runs of a conversation, yours unless you name one. "run": every step of one run with its time, tokens and result size; the newest unless you give its id. "activity": what ended lately, in your project. "errors": what failed lately, in answers, in Workstation and in studios. "record": the commands and tools that ran in your project, who asked, and what the person agreed to; search it with `query`.',
  parameters: obj({
    action: oneOf(["runs", "run", "activity", "errors", "record"]),
    conversation: opt(int({ description: "runs, run: another conversation." })),
    id: opt(int({ description: "run: its id from runs." })),
    query: opt(str({ description: "record: words to find." })),
    count: opt(int({ description: "How many, 1 to 50. Default 10." })),
  }),
  outputLimits: { retain: "head" },
  replay: "safe",
  execute: async (args, api) => {
    const ops = admin.ops;
    if (ops === undefined) return refusal("Workstation is not ready.");
    const caller = Number(api.conversationId);
    const may = near(ops, caller);
    const count = Math.min(50, Math.max(1, args.count ?? 10));
    const id = args.conversation ?? caller;
    const { traces, runs, workspace } = {
      traces: ops.host.traces,
      runs: ops.host.runs,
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
        case "activity":
        case "errors": {
          const events = (runs.activityLog?.list(500) ?? [])
            .filter(
              (event) =>
                (event.conversationId === undefined
                  ? args.action === "activity"
                  : may(event.conversationId)) &&
                (args.action === "activity" || event.outcome === "failed"),
            )
            .slice(0, count)
            .map(
              (event) =>
                `${when(event.at)}  ${event.conversationId === undefined ? event.kind : `conversation ${event.conversationId}`}  "${event.title}"  ${event.outcome ?? ""} ${took(event.ms)}${event.tokens === undefined ? "" : ` ${event.tokens} tokens`}${event.text === undefined ? "" : `\n    ${event.text}`}`,
            );
          if (args.action === "activity")
            return text(events.join("\n") || "Nothing yet.");
          const own = (workspace().reports ?? [])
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
        description: "Read the steps of a run, recent activity and errors.",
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
