// `delegate`: hands a task to a coding agent installed on the machine (Antigravity, Codex, Claude Code) and returns
// its answer. The agent runs in the conversation's folder through its own non-interactive mode, its progress streams
// into the tool call's output, and Stop on the call kills its process group. Its own group, "Other agents", is off by
// default, like the folder tools: the agent acts with its own permissions, which Workstation can narrow only through
// the agent's flags (see each adapter). The design note is docs/discovery/tools-and-configuration.md.

import { randomUUID } from "node:crypto";
import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import { obj, oneOf, opt, str } from "@earendil-works/pi-schema";
import type {
  DelegateAgentId,
  DelegateEvent,
  DelegateMode,
} from "@workstation/protocol";
import type { ToolGroupEntry } from "../tools/catalog.ts";
import { ADAPTERS, adapterFor, childEnv, findProgram } from "./discover.ts";
import {
  AUTO,
  exhausted,
  markExhausted,
  outOfTokens,
  vendorOrder,
} from "./order.ts";
import { runDelegate } from "./run.ts";
import { addRun, setLaunch, updateRun } from "./runs.ts";
import { accountFor, terminalCommand } from "./terminal.ts";

export const DELEGATE_TOOL = "delegate";

/** What the call shows while it runs. */
export type DelegateDetails = {
  agent: DelegateAgentId;
  runId: string;
  sessionId?: string;
};

/** One event as a line of the call's output. */
export function render(event: DelegateEvent): string {
  switch (event.type) {
    case "session":
      return "";
    case "text":
      return event.delta ? event.text : `${event.text}\n`;
    case "tool":
      if (event.phase === "start")
        return `\n▸ ${event.name}${event.detail ? ` ${event.detail}` : ""}\n`;
      return event.ok === false ? `  ✗ ${event.name} failed\n` : "";
    case "result":
      return "";
    case "error":
      return `\n! ${event.message}\n`;
  }
}

function describe(): string {
  const lines = ADAPTERS.map((adapter) => {
    const found = findProgram(adapter.binaries) !== undefined;
    return `- ${adapter.id}: ${adapter.label}${found ? "" : " (not installed here)"}`;
  });
  return [
    "Hand a task to another coding agent installed on this machine and get its final answer back. It runs in this conversation's folder, sees none of this conversation, and cannot ask questions: describe the task completely.",
    "Agents:",
    ...lines,
    "Use it only when the person asks for another agent, or a skill says it is written for one. Do not use it to run a skill or a task you could do yourself: the person sees every delegation, and it runs with that agent's own tools and permissions.",
    "Its result ends with a shell command that opens the agent's session in a terminal: pass it on when the person may want to look at or continue that session.",
    'mode "read-only" (default) lets it read and answer; "edit" lets it change files in the folder. Pass `session` from an earlier result to continue that agent\'s session.',
  ].join("\n");
}

export const delegateTool = defineTool({
  name: DELEGATE_TOOL,
  get description() {
    return describe();
  },
  parameters: obj({
    agent: oneOf([...ADAPTERS.map((adapter) => adapter.id), AUTO]),
    task: str({ description: "The whole task, with everything needed." }),
    mode: opt(oneOf(["read-only", "edit"])),
    session: opt(
      str({ description: "An earlier run's session ID, to continue it." }),
    ),
  }),
  // A rerun after a crash would start the agent again, and it may already have changed files.
  replay: "unsafe",
  outputLimits: { retain: "tail" },
  async execute(args, api, context) {
    type Out = {
      output: { type: "text"; text: string }[];
      isError?: true;
    };
    const attempt = async (agentId: string): Promise<Out> => {
      const adapter = adapterFor(agentId);
      const program =
        adapter === undefined ? undefined : findProgram(adapter.binaries);
      if (adapter === undefined || program === undefined)
        return {
          output: [
            {
              type: "text",
              text: `${adapter?.label ?? agentId} is not installed on this machine.`,
            },
          ],
          isError: true,
        };
      const cwd = api.env?.cwd;
      if (cwd === undefined)
        return {
          output: [
            {
              type: "text",
              text: "This conversation has no folder for the agent to work in.",
            },
          ],
          isError: true,
        };
      const mode = (args.mode ?? "read-only") as DelegateMode;
      const runId = randomUUID();
      const account = accountFor(adapter, program);
      addRun({
        id: runId,
        callId: api.callId,
        cwd,
        conversationId: api.conversationId,
        taskId: api.taskId,
        agent: adapter.id,
        mode,
        task: args.task.slice(0, 300),
        status: "running",
        startedAt: Date.now(),
      });
      await api.details({ agent: adapter.id, runId }, context);
      api.output(`${adapter.label}, ${mode}, in ${cwd}\n`);

      const outcome = await runDelegate({
        program,
        args: adapter.args({
          task: args.task,
          mode,
          resume: args.session,
          cwd,
        }),
        cwd,
        env: { ...childEnv(), ...account },
        parse: adapter.parser(),
        signal: context.abortSignal,
        onEvent: (event) => {
          if (event.type === "session") {
            updateRun(runId, {
              sessionId: event.sessionId,
              terminalCommand: terminalCommand({
                adapter,
                program,
                cwd,
                sessionId: event.sessionId,
                account,
              }),
            });
            setLaunch(runId, {
              program,
              args: adapter.resume(event.sessionId),
              cwd,
              account,
            });
            void api
              .details(
                { agent: adapter.id, runId, sessionId: event.sessionId },
                context,
              )
              .catch(() => undefined);
          }
          const line = render(event);
          if (line !== "") api.output(line);
        },
      });
      updateRun(runId, {
        status: outcome.stopped ? "stopped" : outcome.ok ? "done" : "failed",
        endedAt: Date.now(),
        ...(outcome.usage === undefined ? {} : { usage: outcome.usage }),
      });
      // Stopped by the person: the call ends as Durable's abort, as `bash` does.
      if (outcome.stopped && context.abortSignal?.aborted)
        throw new Error("Stopped.");

      const usage = outcome.usage;
      const facts = [
        outcome.sessionId === undefined
          ? undefined
          : `session ${outcome.sessionId}`,
        usage?.inputTokens === undefined
          ? undefined
          : `${usage.inputTokens} in / ${usage.outputTokens ?? 0} out tokens`,
        usage?.costUsd === undefined
          ? undefined
          : `$${usage.costUsd.toFixed(4)}`,
      ].filter((fact) => fact !== undefined);
      const heading = `${adapter.label} ${outcome.ok ? "finished" : "failed"}${facts.length === 0 ? "" : ` (${facts.join(", ")})`}.`;
      const tail =
        !outcome.ok && outcome.stderr !== ""
          ? `\n\nIts error output ended with:\n${outcome.stderr.slice(-1_500)}`
          : "";
      const resume =
        outcome.sessionId === undefined
          ? ""
          : `\n\nTo open this session in a terminal:\n${terminalCommand({ adapter, program, cwd, sessionId: outcome.sessionId, account })}`;
      return {
        output: [
          {
            type: "text",
            text: `${heading}\n\n${outcome.text}${tail}${resume}`,
          },
        ],
        ...(outcome.ok ? {} : { isError: true }),
      };
    };
    if (args.agent !== AUTO) return attempt(args.agent);
    // "auto": the owner's delegation order, over the agents installed here, skipping those marked out of tokens.
    const tried: string[] = [];
    let last: Out | undefined;
    for (const id of vendorOrder()) {
      const adapter = adapterFor(id);
      if (adapter === undefined || findProgram(adapter.binaries) === undefined)
        continue;
      const out = exhausted(id);
      if (out !== undefined) {
        tried.push(`${adapter.label}: skipped, ${out}`);
        continue;
      }
      last = await attempt(id);
      const text = last.output.map((block) => block.text).join("\n");
      if (last.isError !== true) {
        return tried.length === 0
          ? last
          : {
              ...last,
              output: [
                {
                  type: "text" as const,
                  text: `${tried.join("\n")}\n\n${text}`,
                },
              ],
            };
      }
      const reason = outOfTokens(text);
      if (reason === undefined) return last;
      markExhausted(id, reason);
      tried.push(`${adapter.label}: ${reason}, moved on`);
    }
    if (last !== undefined)
      return {
        ...last,
        output: [
          {
            type: "text" as const,
            text: `${tried.join("\n")}\n\nNo agent in the delegation order could take the task.\n\n${last.output.map((block) => block.text).join("\n")}`,
          },
        ],
      };
    return {
      output: [
        {
          type: "text" as const,
          text: `No agent in the delegation order is installed and available.${tried.length === 0 ? "" : `\n${tried.join("\n")}`}`,
        },
      ],
      isError: true,
    };
  },
});

/** "Other agents": the delegate tool. Off by default, and needs a folder for the agent to work in. */
export function delegateGroup(): ToolGroupEntry {
  return {
    id: "delegate",
    name: "Other agents",
    description:
      "Hand a task to a coding agent installed on this machine: Antigravity, Codex or Claude Code.",
    kind: "agent",
    needsFolder: true,
    tools: [
      {
        name: DELEGATE_TOOL,
        label: "Delegate",
        description:
          "Run a task with an installed coding agent and return its answer.",
        enabledByDefault: false,
      },
    ],
    extension: defineExtension({
      name: "workstation-delegate",
      tools: [delegateTool],
    }),
    registrations: [delegateTool],
  };
}
