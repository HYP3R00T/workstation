// A project's tools, skills and agents, three sections: each follows the machine's switch ("Machine (On)") until the
// project sets its own. The machine's are in Preferences › Tools and Skills; a conversation can still override either for
// itself in the sidebar.

import type {
  AgentDefCatalog,
  Project,
  SkillCatalog,
  ToolCatalog,
} from "@workstation/protocol";
import { onByDefault } from "@workstation/protocol";
import { ErrorLine } from "@workstation/ui";
import { type ReactNode, useState } from "react";
import {
  agentItems,
  skillItems,
  toolItems,
} from "@/features/switches/groups.tsx";
import {
  countOn,
  type SwitchItem,
  SwitchList,
  SwitchRows,
} from "@/features/switches/SwitchList.tsx";
import { switchable } from "@/features/switches/skill-groups.ts";
import {
  type SwitchChange,
  type SwitchKind,
  setSwitches,
} from "@/features/switches/switches.ts";
import { useFetched } from "@/lib/use-fetched.ts";

/** What this project gets: its own switch where it has one, the machine's otherwise. */
const look = (own: boolean | undefined, machine: boolean) => ({
  on: own ?? machine,
  follow: { own, machine },
});

export function ProjectToolsSkills({ project }: { project: Project }) {
  // The machine's own: what a project without its own switches gets.
  const tools = useFetched<ToolCatalog>("/api/tools").value;
  const skills = useFetched<SkillCatalog>("/api/skills").value;
  const agents = useFetched<AgentDefCatalog>("/api/agent-defs").value;
  const [error, setError] = useState<string>();
  const change = (kind: SwitchKind) => (values: SwitchChange) =>
    void setSwitches({ at: "project", id: project.id }, kind, values).then(
      setError,
    );
  const toolGroups = toolItems(
    // Groups only coordinators have are not switches of a project.
    (tools?.groups ?? []).filter((group) => group.scope === undefined),
    (tool, group) =>
      look(
        project.tools?.[tool.name],
        tools?.defaults[tool.name] ?? onByDefault(tool, group, project.id),
      ),
  );
  const skillGroups = skillItems(
    (skills?.skills ?? []).filter(switchable),
    (skill) => look(project.skills?.[skill.name], skill.enabled),
  );
  const agentRows = agentItems(agents?.agents ?? [], (agent) =>
    look(project.agents?.[agent.name], agent.enabled),
  );
  return (
    <>
      <ErrorLine className="text-sm">{error}</ErrorLine>
      <Switched
        title="Tools"
        items={toolGroups.flatMap((group) => group.items)}
      >
        <SwitchList
          id="project-tools"
          noun="tools"
          groups={toolGroups}
          onChange={change("tools")}
        />
      </Switched>
      {skillGroups.length === 0 ? null : (
        <Switched
          title="Skills"
          items={skillGroups.flatMap((group) => group.items)}
        >
          <SwitchList
            id="project-skills"
            noun="skills"
            groups={skillGroups}
            onChange={change("skills")}
          />
        </Switched>
      )}
      {agentRows.length === 0 ? null : (
        <Switched title="Agents" items={agentRows}>
          <div className="flex flex-col">
            <SwitchRows items={agentRows} onChange={change("agents")} />
          </div>
        </Switched>
      )}
    </>
  );
}

/** A section with how many of its switches are on for this project. */
function Switched({
  title,
  items,
  children,
}: {
  title: string;
  items: readonly SwitchItem[];
  children: ReactNode;
}) {
  const { on, of } = countOn(items);
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="flex items-baseline gap-2 text-sm font-semibold">
        {title}
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {on} of {of} on
        </span>
      </h3>
      {children}
    </section>
  );
}
