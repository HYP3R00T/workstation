// admin_work: the work ledger and the Inbox.

import { WorkKind, WorkOutcome, WorkState } from "@workstation/protocol";
import { bool, obj, oneOf, opt, str } from "../../engine/schema.ts";
import { projectFor } from "./scope.ts";
import { adminTool } from "./tool.ts";

export const adminWork = adminTool({
  name: "admin_work",
  card: {
    use: "Following what was handed out: what is open, done or stuck.",
    avoid: "The steps of one run: trace shows those.",
    with: ["admin_delegate", "trace"],
  },
  label: "Work ledger",
  summary:
    "List the work handed out and where it stands, add a row by hand, move one along, or clear the owner's Inbox.",
  description:
    "The work ledger: one row per piece of work, who has it and where it stands. Delegation, workers, reports and questions keep it current on their own. Use list to see it; add to track something by hand (a backlog item, or work the owner does); update to move a row along or record its result; clear_inbox to mark every failure and report in the owner's Inbox as seen, when the owner drops the work they are about (such as asking to stop everything). A project's coordinator sees and changes its own project's rows only.",
  parameters: obj({
    action: oneOf(["list", "add", "update", "clear_inbox"] as const),
    state: opt(
      oneOf(WorkState.options, {
        description:
          "With list, only rows in this state (open rows by default). With add or update, the row's state.",
      }),
    ),
    id: opt(str({ description: "With update, the row's id, as [work:id]." })),
    title: opt(str({ description: "With add, what the work is." })),
    project: opt(
      str({ description: "With add or list, a project id or name." }),
    ),
    owner: opt(
      oneOf(["athena", "lead", "worker", "owner"] as const, {
        description: "With add, who has it. Default athena.",
      }),
    ),
    result: opt(
      str({
        description: "With add or update, the result or why it is blocked.",
      }),
    ),
    kind: opt(
      oneOf(WorkKind.options, {
        description:
          "With add or update, what sort of work it is (guessed from the title when not given).",
      }),
    ),
    outcome: opt(
      oneOf(WorkOutcome.options, {
        description:
          "With update, how a finished row went: good, ok, redo or failed.",
      }),
    ),
    all: opt(bool({ description: "With list, include finished rows." })),
  }),
  replay: "safe",
  act: async (args, w, ops) => {
    const own = w.scope.kind === "project" ? w.scope.projectId : undefined;
    if (args.action === "clear_inbox") {
      if (own !== undefined)
        throw new Error("The Inbox is the whole machine's: Athena clears it.");
      await ops.host.inbox.markInboxRead();
      return "Every failure and report in the Inbox is marked seen. Questions still wait.";
    }
    if (args.action === "add") {
      const title = args.title?.trim() ?? "";
      if (title === "") throw new Error("Say what the work is.");
      const projectId =
        args.project === undefined ? own : projectFor(w, args.project).id;
      const row = await ops.host.work.recordWork({
        title,
        owner: args.owner ?? (own === undefined ? "athena" : "lead"),
        projectId,
        requestedBy: w.caller,
        state: args.state ?? "queued",
        result: args.result,
        ...(args.kind === undefined ? {} : { kind: args.kind }),
      });
      return `Added [work:${row.id}] ${row.title} (${row.state}).`;
    }
    if (args.action === "update") {
      const id = (args.id ?? "").trim().replace(/^\[?work:|\]$/g, "");
      if (id === "") throw new Error("Give the row's id.");
      if (
        args.state === undefined &&
        args.result === undefined &&
        args.kind === undefined &&
        args.outcome === undefined
      )
        throw new Error("Give a state, result, kind or outcome.");
      const row = await ops.host.work.updateWork(
        id,
        {
          ...(args.state === undefined ? {} : { state: args.state }),
          ...(args.result === undefined ? {} : { result: args.result }),
          ...(args.kind === undefined ? {} : { kind: args.kind }),
          ...(args.outcome === undefined ? {} : { outcome: args.outcome }),
        },
        own,
      );
      return `[work:${row.id}] is ${row.state.replaceAll("_", " ")}.`;
    }
    const projectId =
      args.project === undefined ? own : projectFor(w, args.project).id;
    const rows = (w.workspace.work ?? [])
      .filter(
        (row) =>
          (projectId === undefined || row.projectId === projectId) &&
          (args.state !== undefined
            ? row.state === args.state
            : args.all === true ||
              (row.state !== "done" && row.state !== "failed")),
      )
      .slice(0, 60);
    if (rows.length === 0) return "No work in the ledger matches.";
    const name = (id: string | undefined) =>
      w.workspace.projects.find((item) => item.id === id)?.name;
    return rows
      .map(
        (row) =>
          `[work:${row.id}] ${row.title} | ${row.state.replaceAll("_", " ")}${row.outcome === undefined ? "" : ` (${row.outcome})`}${row.kind === undefined ? "" : ` | ${row.kind}`}${row.model === undefined ? "" : ` on ${row.model}`} | ${row.owner}${row.conversationId === undefined ? "" : ` [conversation:${row.conversationId}]`}${name(row.projectId) === undefined ? "" : ` | ${name(row.projectId)}`} | updated ${new Date(row.updatedAt).toISOString()}${row.result === undefined ? "" : `\n  ${row.result}`}`,
      )
      .join("\n");
  },
});
