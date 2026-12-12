// The Agents section of the setup sidebar: the agents found for this conversation's folder, each a face, a name and a
// switch; the description is on hover. An agent that is off cannot be reached with `#name` or by delegation here.
import type { AgentState, SetAgents } from "@workstation/protocol";
import { RotateCcwIcon } from "lucide-react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { SWITCH_ROW } from "@/components/SwitchGroup.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { AgentFace } from "@/features/agents/AgentFace.tsx";
import { cn } from "@/lib/utils.ts";
import { OverrideMark } from "./SetupPanel.tsx";
import { SetupSection } from "./SetupSection.tsx";

export function AgentsSection({
  agents,
  onChange,
}: {
  agents: readonly AgentState[];
  onChange: (agents: SetAgents["agents"]) => void;
}) {
  const usable = agents.filter((agent) => agent.status === "ok");
  const on = usable.filter((agent) => agent.enabled).length;
  const own = usable
    .filter((agent) => agent.source === "conversation")
    .map((agent) => agent.name);
  return (
    <SetupSection
      defaultOpen={false}
      id="agents"
      title="Agents"
      summary={usable.length === 0 ? "None" : `${on} of ${usable.length} on`}
      preferences="agentdefs"
      actions={
        own.length === 0 ? null : (
          <ControlButton
            label="Use the project's agents"
            side="left"
            onClick={() =>
              onChange(Object.fromEntries(own.map((name) => [name, null])))
            }
          >
            <RotateCcwIcon />
          </ControlButton>
        )
      }
    >
      {usable.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">None found.</p>
      ) : (
        <ul className="flex flex-col">
          {usable.map((agent) => (
            <li
              key={agent.path}
              className={cn(SWITCH_ROW, "pl-1")}
              title={[agent.description, agent.path].join("\n\n")}
            >
              <AgentFace agent={agent} className="size-4" />
              <span className="min-w-0 flex-1 truncate">{agent.name}</span>
              {agent.source === "conversation" || agent.source === "project" ? (
                <OverrideMark level={agent.source} />
              ) : null}
              <Switch
                size="sm"
                aria-label={agent.name}
                checked={agent.enabled}
                onCheckedChange={(checked) =>
                  onChange({ [agent.name]: checked })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </SetupSection>
  );
}
