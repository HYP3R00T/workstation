// Durable's live tasks as clients see them.

import type { TaskInfo } from "@workstation/protocol";
import type { TaskGraph } from "./durable.ts";

export function toTaskInfo(node: TaskGraph["tasks"][string]): TaskInfo {
  const { state } = node;
  return {
    id: Number(node.id),
    kind: node.kind,
    status: state.status,
    ...("phase" in state ? { phase: state.phase } : {}),
    conversationId: Number(node.conversationId),
    ...(node.owner === undefined ? {} : { owner: Number(node.owner) }),
    background: node.background,
    stopping: node.abortRequested,
    conversations: node.conversations.map(Number),
    ...(state.status === "sleeping" && state.until !== undefined
      ? { until: state.until }
      : {}),
    ...(state.status === "sleeping" && (state.signals?.length ?? 0) > 0
      ? { signals: (state.signals ?? []).map((signal) => signal.signal) }
      : {}),
  };
}
