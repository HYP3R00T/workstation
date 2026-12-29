// The `trace` tool: an agent looks back at what it, or another agent near it, did: the steps of a run with their times,
// tokens and sizes, what happened lately, and what went wrong. A coordinator also reads what was spent. It only reads.
import { defineExtension, defineTool } from "../../../models/engine/durable.ts";
import { int, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { USAGE_VIEWS } from "../admin/usage.ts";
import { admin } from "../lent.ts";
import { ACTIONS, near, refusal } from "./actions.ts";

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
  execute: async ({ action, conversation, ...args }, api, context) => {
    const { ops } = admin;
    if (ops === undefined) return refusal("Workstation is not ready.");
    const caller = Number(api.conversationId);
    const about = conversation ?? caller;
    const may = near(ops, caller);
    if (!may(about))
      return refusal("That conversation is not in your project.");
    const count = Math.min(50, Math.max(1, args.count ?? 10));
    try {
      return await ACTIONS[action]({
        ...{ ops, args, caller, about, may, count, api, context },
      });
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
