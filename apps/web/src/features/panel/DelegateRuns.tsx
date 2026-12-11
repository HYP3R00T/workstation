// The Agents tab's "Other agents" section: the coding agents found on this machine, and the tasks this conversation
// handed to them with the `delegate` tool, with Stop while one runs. Their output is in the tool call in the chat.
import type { DelegateList, TaskInfo } from "@workstation/protocol";
import { SquareIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { DelegateSessionActions } from "./DelegateSession.tsx";

export function DelegateRuns({
  conversationId,
  tasks,
  onStop,
}: {
  conversationId: number;
  /** The live tasks, so the list is read again when a run starts or ends. */
  tasks: readonly TaskInfo[];
  onStop: (taskId: number) => void;
}) {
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

  if (list === undefined) return null;
  const found = list.agents.filter((agent) => agent.found);
  const labels = new Map(list.agents.map((agent) => [agent.id, agent.label]));
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold text-foreground/80">Other agents</h3>
      <p className="text-xs text-muted-foreground">
        {found.length === 0
          ? "No coding agents found on this machine."
          : `Found: ${found
              .map(
                (agent) =>
                  `${agent.label}${agent.version === undefined ? "" : ` ${agent.version}`}`,
              )
              .join(
                ", ",
              )}. Switch on Other agents in its tools to hand them tasks.`}
      </p>
      {list.runs.length === 0 ? null : (
        <ul className="flex flex-col">
          {list.runs.map((run) => (
            <li
              key={run.id}
              className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted"
            >
              <span className="min-w-0 flex-1 truncate" title={run.task}>
                <span className="text-muted-foreground">
                  {labels.get(run.agent) ?? run.agent}:{" "}
                </span>
                {run.task}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {run.status}
              </span>
              <DelegateSessionActions run={run} terminal={list.terminal} />
              {run.status === "running" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  title="Stop this agent"
                  aria-label="Stop this agent"
                  onClick={() => onStop(run.taskId)}
                >
                  <SquareIcon className="size-3" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
