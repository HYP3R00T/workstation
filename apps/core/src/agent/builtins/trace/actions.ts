// What the `trace` tool answers for each of its actions. Each reads only what the asking agent may see.
import type { ActivityEvent, RecordEntry } from "@workstation/protocol";
import type { Context } from "../../../models/engine/chord-context.ts";
import type {
  ToolExecutionApi,
  ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { showRun, showStep, took, when } from "../../../models/engine/trace.ts";
import { neededMode } from "../admin/admin-mode.ts";
import type { AdminOps } from "../admin/ops.ts";
import { blockedByMode } from "../admin/tool.ts";
import { showUsage, type USAGE_VIEWS } from "../admin/usage.ts";
import { studioTools } from "../studios/lent.ts";
import { showAsked, showTroubles } from "./setbacks.ts";

export const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
export const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

/** The conversations an agent may look at: Athena all, one in a project its project's, any other itself and its own. */
export function near(ops: AdminOps, caller: number): (id: number) => boolean {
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

export type TraceArgs = {
  id?: number;
  query?: string;
  before?: number;
  count?: number;
  view?: (typeof USAGE_VIEWS)[number];
};

type Look = {
  ops: AdminOps;
  args: TraceArgs;
  /** Who asks, which conversation they ask about, and whether they may see another. */
  caller: number;
  about: number;
  may: (id: number) => boolean;
  count: number;
  api: ToolExecutionApi;
  context: Context;
};

type Said = Exclude<Awaited<ReturnType<typeof blockedByMode>>, undefined>;
type Action = (look: Look) => Promise<Said> | Said;

/** What ended lately, as far as the agent may see it. */
const events = (
  { ops, may, count }: Look,
  wanted: (event: ActivityEvent) => boolean,
) =>
  (ops.host.answerLog.activity?.list(500) ?? [])
    .filter(
      (event) =>
        wanted(event) &&
        (event.conversationId === undefined || may(event.conversationId)),
    )
    .slice(0, count)
    .map(
      (event) =>
        `${when(event.at)}  ${event.conversationId === undefined ? event.kind : `conversation ${event.conversationId}`}  "${event.title}"  ${event.outcome ?? ""} ${took(event.ms)}${event.tokens === undefined ? "" : ` ${event.tokens} tokens`}${event.text === undefined ? "" : `\n    ${event.text}`}`,
    );

/** What went wrong in Workstation itself. */
const ownWarnings = ({ ops, may, count }: Look) =>
  ops.host.env.record
    .warnings()
    .filter(
      (report) =>
        report.conversationId === undefined || may(report.conversationId),
    )
    .slice(0, count)
    .map(
      (report) =>
        `${when(report.at)}  ${report.kind}${report.extension === undefined ? "" : ` in ${report.extension}`}: ${report.message.slice(0, 500)}`,
    );

const studioProblems = () => {
  const { host } = studioTools;
  return (host?.list().studios ?? []).flatMap((studio) =>
    (host?.problems(studio.id) ?? [])
      .slice(0, 3)
      .map(
        (problem) =>
          `${when(problem.at)}  studio ${studio.id}: ${problem.message}`,
      ),
  );
};

const troubles =
  (action: "failed" | "refused"): Action =>
  ({ ops, args: { query, before }, count, may }) =>
    text(
      showTroubles(ops.host.env.record, action, {
        query,
        before,
        count,
        in: may,
      }),
    );

export const ACTIONS = {
  runs: async ({ ops, about, count }) =>
    text(
      (await ops.host.traces.runs(about, count))
        .toReversed()
        .map(showRun)
        .join("\n") || "No runs yet.",
    ),
  run: async ({ ops, about, args }) => {
    const run = await ops.host.traces.run(about, { entry: args.id });
    return text(
      [showRun(run), ...run.steps.map((step) => showStep(step, run.at))].join(
        "\n",
      ),
    );
  },
  activity: (look) =>
    text(events(look, () => true).join("\n") || "Nothing yet."),
  errors: (look) => {
    const answers = events(
      look,
      ({ conversationId, outcome }) =>
        conversationId !== undefined &&
        (outcome === "failed" || outcome === "stopped"),
    );
    const own = ownWarnings(look);
    const studios = studioProblems();
    return text(
      [
        ...(answers.length === 0 ? [] : ["Answers:", ...answers]),
        ...(own.length === 0 ? [] : ["Workstation:", ...own]),
        ...(studios.length === 0 ? [] : ["Studios:", ...studios]),
      ].join("\n") || "Nothing failed.",
    );
  },
  record: ({ ops, args, caller, may, count }) =>
    text(
      ops.host.env.record
        .find({
          query: args.query,
          count,
          ...(caller === ops.host.store.coordinatorId ? {} : { in: may }),
        })
        .entries.map(showRecorded)
        .join("\n") || "Nothing found.",
    ),
  failed: troubles("failed"),
  refused: troubles("refused"),
  asked: ({ ops, args: { query, before }, count, may }) =>
    text(showAsked(ops.host.env.record, { query, before, count, in: may })),
  usage: async ({ ops, args, caller, api, context }) => {
    const scope = ops.scopeOf(caller);
    const coordinates =
      scope?.kind === "global" ||
      ops.host.store.find(caller)?.coordinatorOf !== undefined;
    if (scope === undefined || !coordinates)
      return refusal("Only a coordinator reads what was spent.");
    const blocked =
      scope.kind === "global"
        ? await blockedByMode(
            neededMode("trace", { action: "usage", ...args }),
            ops,
            api,
            context,
          )
        : undefined;
    if (blocked !== undefined) return blocked;
    return text(
      await showUsage(
        { view: args.view ?? "summary", limit: args.count ?? 20 },
        { workspace: ops.host.workspace(), scope, caller },
        ops,
      ),
    );
  },
} satisfies Record<string, Action>;
