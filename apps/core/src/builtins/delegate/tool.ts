// A coding agent installed on the machine (Antigravity, Codex, Claude Code), one of the three ways the `agent` tool
// (tools/agent.ts) runs a task: it hands the task to the program and returns its answer. The agent runs in the conversation's folder through its own non-interactive mode, its progress streams
// into the tool call's output, and Stop on the call kills its process group. Its own group, "Other agents", is off by
// default, like the folder tools: the agent acts with its own permissions, which Workstation can narrow only through
// the agent's flags (see each adapter). The design note is docs/discovery/tools-and-configuration.md.

import { randomUUID } from "node:crypto";
import type {
  DelegateAgentId,
  DelegateEvent,
  DelegateMode,
} from "@workstation/protocol";
import { agentDefs, checkoutNote, workers } from "../../agents/use.ts";
import { endTurn } from "../../conversation/folder-lock.ts";
import { defineTool } from "../../engine/durable.ts";
import { obj, oneOf, opt, str } from "../../engine/schema.ts";
import { ADAPTERS, adapterFor, childEnv, findProgram } from "./discover.ts";
import {
  AUTO,
  delegation,
  exhausted,
  isBlocked,
  markExhausted,
  outOfTokens,
  vendorOrder,
} from "./order.ts";
import { runDelegate } from "./run.ts";
import { addRun, setLaunch, updateRun } from "./runs.ts";
import { accountFor, terminalCommand } from "./terminal.ts";

export const DELEGATE_TOOL = "delegate";

/** The IDs `agent` takes for a coding agent. */
export const ADAPTER_IDS: readonly string[] = ADAPTERS.map(
  (adapter) => adapter.id,
);

/** A task shorter than this, with no stated reason, goes to the built-in worker instead. */
const SMALL_TASK = 700;

function refuse(text: string) {
  return {
    output: [{ type: "text" as const, text }],
    isError: true as const,
  };
}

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
    "Use it only when the person asks for another agent, or a skill says it is written for one, or the task is big enough (a multi-file change, a long investigation) that a coding agent adds value. Do not use it for small tasks such as a few git or shell commands, reading a file, or running a skill: do those yourself or with the built-in subagent. The person sees every delegation, and it runs with that agent's own tools and permissions; its own permission checks can refuse commands, and it cannot ask. An answer that says commands were refused, or no answer, means the task is not done.",
    "Its result ends with a shell command that opens the agent's session in a terminal: pass it on when the person may want to look at or continue that session.",
    'mode "read-only" (default) lets it read and answer; "edit" lets it change files in the folder. Pass `session` from an earlier result to continue that agent\'s session: it remembers the work so far. The work ledger keeps every session (admin_work list), so it can be continued later, after a restart too.',
  ].join("\n");
}

/** The coding agents Workstation can run, by ID, and whether each is installed here. */
export function installedAgents(): {
  id: string;
  label: string;
  installed: boolean;
}[] {
  return ADAPTERS.map((adapter) => ({
    id: adapter.id,
    label: adapter.label,
    installed: findProgram(adapter.binaries) !== undefined,
  }));
}

/** Not offered to the model by this name: `agent` calls its `execute` with its own call. */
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
    why: opt(
      oneOf(["named-by-owner", "large-task"], {
        description:
          "Why a coding agent and not the built-in subagent: the owner named it, or the task is large (many files, a long investigation). Required for a short task.",
      }),
    ),
  }),
  // A rerun after a crash would start the agent again, and it may already have changed files.
  replay: "unsafe",
  outputLimits: { retain: "tail" },
  async execute(args, api, context) {
    type Out = {
      output: { type: "text"; text: string }[];
      isError?: true;
      /** It could not do the work because its own permission or sandbox checks stopped its commands. */
      blocked?: true;
    };
    // Rules Core holds whatever the model chooses: the owner's switches apply to a named agent too, and a short
    // task needs a stated reason, otherwise the built-in worker takes it.
    if (args.agent !== AUTO) {
      const item = delegation
        .order()
        .find((entry) => entry.backend === args.agent);
      if (item !== undefined && !item.enabled)
        return refuse(
          `${args.agent} is switched off: the owner allows external agents in Preferences, Agents, and orders them there. Use the built-in worker (no agent named).`,
        );
    }
    if (
      args.why === undefined &&
      args.session === undefined &&
      args.task.length < SMALL_TASK
    )
      return refuse(
        "This looks like a small task. Do it with the built-in worker (the agent tool with no agent named), or yourself. Name a coding agent again with `why` only if the owner named it or the task is large.",
      );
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
      const mode = (args.mode ?? "read-only") as DelegateMode;
      // An agent that may change files works in the project's dev worktree when the project uses one. A resumed session
      // stays where it was.
      const checkout =
        mode === "read-only" || args.session !== undefined
          ? undefined
          : await agentDefs.checkout(
              api.conversationId,
              `delegate-${api.taskId}`,
            );
      const cwd = checkout?.path ?? api.env?.cwd;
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

      // Tool calls the agent made that failed, so a run that ends with no report can say why.
      const failedTools: string[] = [];
      // The session goes in the work ledger as soon as the agent names it, so it outlives this call and Core.
      let sessionId = args.session;
      const ledger = (state: "running" | "done" | "failed", result?: string) =>
        sessionId === undefined
          ? Promise.resolve()
          : workers
              .outsideRun({
                conversationId: api.conversationId,
                agent: adapter.id,
                sessionId,
                cwd,
                task: args.task,
                state,
                ...(result === undefined ? {} : { result }),
              })
              .catch(() => undefined);
      const outcome = await runDelegate({
        program,
        args: adapter.args({
          task:
            checkout === undefined
              ? args.task
              : `${checkoutNote(checkout)}\n\n${args.task}`,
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
            sessionId = event.sessionId;
            void ledger("running");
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
          if (
            event.type === "tool" &&
            event.phase === "end" &&
            event.ok === false
          )
            failedTools.push(
              `${event.name}${event.detail ? `: ${event.detail.slice(0, 120)}` : ""}`,
            );
          const line = render(event);
          if (line !== "") api.output(line);
        },
      });
      // A "success" with no answer is a failure: the person and the coordinator have nothing to use.
      const noReport = outcome.ok && outcome.text.trim() === "";
      const ok = outcome.ok && !noReport;
      const blocked =
        !outcome.stopped &&
        failedTools.length > 0 &&
        (noReport || !outcome.ok) &&
        isBlocked([outcome.text, ...failedTools].join("\n"), noReport);
      updateRun(runId, {
        status: outcome.stopped ? "stopped" : ok ? "done" : "failed",
        endedAt: Date.now(),
        ...(outcome.usage === undefined ? {} : { usage: outcome.usage }),
      });
      await ledger(
        ok ? "done" : "failed",
        outcome.text.trim().replace(/\s+/g, " ").slice(0, 300) ||
          (outcome.stopped ? "Stopped." : "Ended without a report."),
      );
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
      const heading = `${adapter.label} ${ok ? "finished" : "failed"}${facts.length === 0 ? "" : ` (${facts.join(", ")})`}.`;
      const why = blocked
        ? `\n\nIt could not do the task: ${failedTools.length} of its commands were refused by its own permission or sandbox checks (${failedTools.slice(0, 2).join("; ")}). Nothing was changed by it that you can rely on. Do the task with another agent, or with the built-in worker (no agent named), which runs with this conversation's tools.`
        : noReport
          ? "\n\nIt ended without a report. Treat the task as not done."
          : "";
      const tail =
        !ok && outcome.stderr !== ""
          ? `\n\nIts error output ended with:\n${outcome.stderr.slice(-1_500)}`
          : "";
      const branch =
        checkout === undefined
          ? ""
          : `\n\nIt worked in the dev worktree at ${checkout.path}, on the branch ${checkout.branch}.`;
      const resume =
        outcome.sessionId === undefined
          ? ""
          : `\n\nTo open this session in a terminal:\n${terminalCommand({ adapter, program, cwd, sessionId: outcome.sessionId, account })}`;
      return {
        output: [
          {
            type: "text",
            text: `${heading}\n\n${outcome.text}${why}${tail}${branch}${resume}`,
          },
        ],
        ...(ok ? {} : { isError: true }),
        ...(blocked ? { blocked: true as const } : {}),
      };
    };
    // A coding agent taking turns for a folder outside git lets the next worker start when it ends.
    try {
      if (args.agent !== AUTO) return await attempt(args.agent);
      // "auto": the owner's delegation order, over the agents installed here, skipping those marked out of tokens.
      const tried: string[] = [];
      let last: Out | undefined;
      for (const id of vendorOrder()) {
        const adapter = adapterFor(id);
        if (
          adapter === undefined ||
          findProgram(adapter.binaries) === undefined
        )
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
        if (last.blocked === true) {
          tried.push(
            `${adapter.label}: its permission checks blocked the task, moved on`,
          );
          continue;
        }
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
    } finally {
      endTurn(`delegate-${api.taskId}`);
    }
  },
});
