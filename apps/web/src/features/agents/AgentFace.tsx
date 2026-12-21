// An agent's face: its `avatar` seed (its name when it has none) in its `color`, as the coordinator's is drawn. Used in
// the agents lists, the `#` list and the conversation header, so one agent looks the same everywhere.
import { ProjectColor } from "@workstation/protocol";
import { Avatar } from "@/features/coordinator/Avatar.tsx";

/** A colour name an agent file gave, when it is one of the project colours; otherwise the default. */
export function agentColor(color: string | undefined): ProjectColor {
  const parsed = ProjectColor.safeParse(color?.trim().toLowerCase());
  return parsed.success ? parsed.data : "default";
}

export function AgentFace({
  agent,
  className,
}: {
  agent: {
    name: string;
    avatar?: string | undefined;
    color?: string | undefined;
  };
  className?: string;
}) {
  return (
    <Avatar
      avatar={agent.avatar ?? agent.name}
      color={agentColor(agent.color)}
      {...(className === undefined ? {} : { className })}
    />
  );
}
