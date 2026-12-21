// The coding agents found on this machine, and the tasks this conversation handed to them with the `delegate` tool.
// The Agents section lists the runs beside the subagents, with Stop while one runs; their output is in the tool call
// in the chat.
import type { DelegateList, TaskInfo } from "@workstation/protocol";
import { useEffect, useState } from "react";

/** The delegate runs of a conversation, read again when a live task starts or ends. */
export function useDelegates(
  conversationId: number,
  tasks: readonly TaskInfo[],
): DelegateList | undefined {
  const [list, setList] = useState<DelegateList>();
  const taskKey = tasks.map((task) => task.id).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: taskKey is the reason to read again
  useEffect(() => {
    let current = true;
    void fetch(`/api/conversations/${conversationId}/delegates`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: DelegateList | undefined) => {
        if (current && body !== undefined) setList(body);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [conversationId, taskKey]);
  return list;
}
