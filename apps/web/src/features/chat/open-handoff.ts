// Where a task that was handed over can be followed: in the thread it got, in the Agents list, or, for one of Claude
// Code's own helpers, in the Activity panel. Both the step in that panel and its card open it.
import type { SubagentList, Workspace } from "@workstation/protocol";
import { createContext } from "react";
import { read } from "@/lib/api.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { requestAgent } from "@/state/open-agent.ts";
import { showHelper } from "@/state/shown-answer.ts";
import { useOpenToolbox } from "@/state/toolbox.ts";
import { delegateArgs, startedTask } from "./delegate-args.ts";
import type { ToolStep } from "./ToolSteps.tsx";

/** Opens the work of a step that handed it over; none where a card is drawn apart from its conversation. */
export const OpenHandoff = createContext<
  ((step: ToolStep) => void) | undefined
>(undefined);

export function useOpenHandoff(
  conversationId: number | undefined,
  workspace: Workspace | undefined,
): (step: ToolStep) => void {
  const openToolbox = useOpenToolbox();
  const onClaudeCode = useOnClaudeCode();
  return (step) => {
    if (conversationId === undefined) return;
    const { task = "" } = delegateArgs(step.arguments?.text);
    const show = (id: number | undefined) => {
      if (workspace?.conversations.some((item) => item.id === id) === true) {
        window.dispatchEvent(
          new CustomEvent("workstation:open-conversation", { detail: id }),
        );
        return;
      }
      requestAgent(task, id);
      openToolbox("agents");
    };
    const started = startedTask(step.result?.output.text);
    const child = step.result?.conversationId;
    if (started !== undefined)
      void read<SubagentList>(
        `/api/conversations/${conversationId}/agents`,
      ).then((list) =>
        show(list?.agents.find(({ taskId }) => taskId === started)?.id),
      );
    else if (child !== undefined || !onClaudeCode) show(child);
    else showHelper(conversationId, { id: step.callId, title: task });
  };
}
