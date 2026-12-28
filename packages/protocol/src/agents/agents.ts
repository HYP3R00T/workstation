// Subagents: the child conversations a conversation's tool calls own. They never appear in the conversation list; the
// panel's Agents tab lists them and reads their transcripts, read-only. The design note is
// docs/designs/data-and-settings.md
import { z } from "zod";

export const SubagentInfo = z.object({
  /** The child conversation. */
  id: z.number().int(),
  /** The tool call's task that owns it. */
  taskId: z.number().int(),
  /** The start of the task it was given. */
  task: z.string(),
  /** Its owning call is still live. */
  running: z.boolean(),
  /** It waits for others to end before it starts: only so many run at once. */
  queued: z.boolean().optional(),
  /** While queued: agents and studios use too much memory for it to start now. */
  waitsForMemory: z.boolean().optional(),
  /** Background: it outlives the answer that started it. */
  background: z.boolean(),
  /** When it started, in milliseconds since the epoch, when that is known. */
  startedAt: z.number().optional(),
});
export type SubagentInfo = z.infer<typeof SubagentInfo>;

/** `GET /api/conversations/:id/agents`: newest first. */
export const SubagentList = z.object({ agents: z.array(SubagentInfo) });
export type SubagentList = z.infer<typeof SubagentList>;
