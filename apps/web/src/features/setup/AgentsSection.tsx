// The Agents section of the setup sidebar: the agents found for this conversation's folder, each a face, a name and a
// switch; the description is on hover. An agent that is off cannot be reached with `#name` or by delegation here.
import type { AgentState, SetAgents } from "@workstation/protocol";
import { cn, Hint, SWITCH_ROW, Switch } from "@workstation/ui";
import { AgentFace } from "@/features/agents/AgentFace.tsx";
import { SetupSection } from "./SetupSection.tsx";

export function AgentsSection({
  agents,
  onChange,
}: {
  agents: readonly AgentState[];
  onChange: (agents: SetAgents["agents"]) => void;
}) {
  // Workstation's own profiles are not switched: a conversation has one by what it is.
  const usable = agents.filter(
    (agent) => agent.status === "ok" && agent.scope !== "builtin",
  );
  const on = usable.filter((agent) => agent.enabled).length;
  return (
    <SetupSection
      defaultOpen={false}
      id="agents"
      title="Agents"
      summary={usable.length === 0 ? "—" : `${on}/${usable.length}`}
    >
      {usable.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">None found.</p>
      ) : (
        <ul className="flex flex-col">
          {usable.map((agent) => (
            <Hint
              key={agent.path}
              label={[agent.description, agent.path].join("\n\n")}
              render={<li className={cn(SWITCH_ROW, "pl-1")} />}
            >
              <AgentFace agent={agent} className="size-4" />
              <span className="min-w-0 flex-1 truncate">{agent.name}</span>
              <Switch
                size="sm"
                aria-label={agent.name}
                checked={agent.enabled}
                onCheckedChange={(checked) =>
                  onChange({ [agent.name]: checked })
                }
              />
            </Hint>
          ))}
        </ul>
      )}
    </SetupSection>
  );
}
