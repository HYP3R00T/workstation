// Delegated runs: a task handed to a coding agent installed on the machine (Antigravity, Codex, Claude Code), through
// that agent's own non-interactive mode. Each adapter turns the agent's stream into these events, so Core and the web
// app read one format whatever the agent. The design note is docs/discovery/tools-and-configuration.md, "Other agents
// as tools".
import { z } from "zod";

/** The agents Core has an adapter for. */
export const DelegateAgentId = z.enum(["antigravity", "codex", "claude-code"]);
export type DelegateAgentId = z.infer<typeof DelegateAgentId>;

/**
 * What the delegated agent may do. `read-only` asks for each agent's most restrictive non-interactive mode; `edit` lets
 * it change files in the folder. Neither lets it ask the person: one-shot modes refuse or skip approvals themselves.
 */
export const DelegateMode = z.enum(["read-only", "edit"]);
export type DelegateMode = z.infer<typeof DelegateMode>;

export const DelegateUsage = z.object({
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  /** Only Claude Code reports one: its list-price estimate. */
  costUsd: z.number().optional(),
});
export type DelegateUsage = z.infer<typeof DelegateUsage>;

/** One normalized event from a delegated run. */
export const DelegateEvent = z.discriminatedUnion("type", [
  /** The agent's own session or conversation ID, for resuming it. */
  z.object({ type: z.literal("session"), sessionId: z.string() }),
  /** Answer text: a piece of a streamed message (`delta`), or a whole message. */
  z.object({ type: z.literal("text"), text: z.string(), delta: z.boolean() }),
  /** A tool the agent ran, as it starts and as it ends. */
  z.object({
    type: z.literal("tool"),
    phase: z.enum(["start", "end"]),
    name: z.string(),
    detail: z.string().optional(),
    ok: z.boolean().optional(),
  }),
  /** The final event: whether the agent says it succeeded, and its answer. */
  z.object({
    type: z.literal("result"),
    ok: z.boolean(),
    text: z.string(),
    usage: DelegateUsage.optional(),
  }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type DelegateEvent = z.infer<typeof DelegateEvent>;

/** An agent Core looked for on this machine. */
export const DelegateAgentInfo = z.object({
  id: DelegateAgentId,
  label: z.string(),
  found: z.boolean(),
  path: z.string().optional(),
  version: z.string().optional(),
});
export type DelegateAgentInfo = z.infer<typeof DelegateAgentInfo>;

export const DelegateRunStatus = z.enum([
  "running",
  "done",
  "failed",
  "stopped",
]);
export type DelegateRunStatus = z.infer<typeof DelegateRunStatus>;

/** One delegated run, kept in Core's memory while it runs and after, until Core restarts. */
export const DelegateRunInfo = z.object({
  id: z.string(),
  conversationId: z.number().int(),
  /** The `delegate` call's task: Stop on it ends the run. */
  taskId: z.number().int(),
  agent: DelegateAgentId,
  mode: DelegateMode,
  /** The start of the task it was given. */
  task: z.string(),
  /** The tool call that started it, so the call in the chat can find its run. */
  callId: z.string(),
  /** The folder it ran in. */
  cwd: z.string(),
  sessionId: z.string().optional(),
  /**
   * A shell command that opens the same session in the agent's own interactive interface: `cd <folder> && <agent's
   * resume command>`, with the agent's account pinned when one is set. Known once the agent reports its session. It
   * resumes the session; it does not attach to a run still going (docs/discovery/tools-and-configuration.md).
   */
  terminalCommand: z.string().optional(),
  status: DelegateRunStatus,
  startedAt: z.number(),
  endedAt: z.number().optional(),
  usage: DelegateUsage.optional(),
});
export type DelegateRunInfo = z.infer<typeof DelegateRunInfo>;

/** `GET /api/conversations/:id/delegates`: the agents found, and this conversation's runs, newest first. */
export const DelegateList = z.object({
  agents: z.array(DelegateAgentInfo),
  runs: z.array(DelegateRunInfo),
  /** Core can open a terminal window on this machine (`POST /api/delegates/:id/terminal`). */
  terminal: z.boolean(),
});
export type DelegateList = z.infer<typeof DelegateList>;

/** `GET /api/delegates/calls/:callId`: the run a `delegate` call started, and whether Core can open a terminal. */
export const DelegateCallRun = z.object({
  run: DelegateRunInfo.optional(),
  terminal: z.boolean(),
});
export type DelegateCallRun = z.infer<typeof DelegateCallRun>;
