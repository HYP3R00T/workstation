// A project's tools, skills and agents, three sections: each follows the machine's switch ("Machine (On)") until the project sets its own. The
// machine's are in Preferences › Tools and Skills; a conversation can still override either for itself in the sidebar.

import type {
  AgentDefCatalog,
  Project,
  SkillCatalog,
  ToolCatalog,
} from "@workstation/protocol";
import { useCallback, useEffect, useState } from "react";
import { SwitchGroup } from "@/components/SwitchGroup.tsx";
import { SettingSelect, SettingsRow } from "@/features/preferences/layout.tsx";
import { groupSkills, switchable } from "@/features/skills/groups.ts";
import { call } from "@/lib/api.ts";

const MACHINE = "machine";

/** The machine's switch, or the project's own: three choices, the first following the machine. */
function Switches({
  label,
  own,
  machineOn,
  onChange,
}: {
  label: string;
  own: boolean | undefined;
  machineOn: boolean;
  onChange: (value: boolean | null) => void;
}) {
  return (
    <SettingSelect
      label={label}
      value={own === undefined ? MACHINE : String(own)}
      items={[
        { value: MACHINE, label: `Machine (${machineOn ? "On" : "Off"})` },
        { value: "true", label: "On" },
        { value: "false", label: "Off" },
      ]}
      onChange={(next) => onChange(next === MACHINE ? null : next === "true")}
    />
  );
}

export function ProjectToolsSkills({ project }: { project: Project }) {
  const [tools, setTools] = useState<ToolCatalog>();
  const [skills, setSkills] = useState<SkillCatalog>();
  const [agents, setAgents] = useState<AgentDefCatalog>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let current = true;
    const read = <T,>(path: string, use: (body: T) => void) =>
      void fetch(path)
        .then((response) => (response.ok ? response.json() : undefined))
        .then((body: T | undefined) => {
          if (current && body !== undefined) use(body);
        })
        .catch(() => undefined);
    read<ToolCatalog>("/api/tools", setTools);
    // The machine's own skills: what a project without its own switches gets.
    read<SkillCatalog>("/api/skills", setSkills);
    read<AgentDefCatalog>("/api/agent-defs", setAgents);
    return () => {
      current = false;
    };
  }, []);
  const send = useCallback(
    async (
      kind: "tools" | "skills" | "agents",
      name: string | Record<string, boolean | null>,
      value?: boolean | null,
    ) => {
      setError(undefined);
      setError(
        await call("PUT", `/api/projects/${project.id}/${kind}`, {
          [kind]: typeof name === "string" ? { [name]: value } : name,
        }),
      );
    },
    [project.id],
  );
  // Groups only coordinators have are not switches of a project.
  const toolGroups = (tools?.groups ?? []).filter(
    (group) => group.scope === undefined,
  );
  // What this project gets: its own switch where it has one, the machine's otherwise.
  const toolOn = (tool: ToolCatalog["groups"][number]["tools"][number]) =>
    project.tools?.[tool.name] ??
    tools?.defaults[tool.name] ??
    tool.enabledByDefault;
  const allTools = toolGroups.flatMap((group) => group.tools);
  const skillList = (skills?.skills ?? []).filter(switchable);
  const skillOn = (skill: (typeof skillList)[number]) =>
    project.skills?.[skill.name] ?? skill.enabled;
  const agentList = (agents?.agents ?? []).filter(
    (agent) => agent.status === "ok",
  );
  const agentOn = (agent: (typeof agentList)[number]) =>
    project.agents?.[agent.name] ?? agent.enabled;
  return (
    <>
      {error === undefined ? null : (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <section aria-label="Tools" className="flex flex-col gap-2">
        <Heading
          title="Tools"
          on={allTools.filter(toolOn).length}
          of={allTools.length}
        />
        <div className="flex flex-col">
          {toolGroups.map((group) => (
            <SwitchGroup
              key={group.id}
              id={`project-tools:${group.id}`}
              title={group.name}
              on={group.tools.filter(toolOn).length}
              of={group.tools.length}
              label={`${group.name} tools`}
              switchLabel={`All ${group.name} tools`}
              hint={group.description}
              bare
              onToggle={(checked) =>
                void send(
                  "tools",
                  Object.fromEntries(
                    group.tools.map((tool) => [tool.name, checked]),
                  ),
                )
              }
            >
              {group.tools.map((tool) => (
                <li key={tool.name}>
                  <SettingsRow label={tool.label} indent>
                    <Switches
                      label={tool.label}
                      own={project.tools?.[tool.name]}
                      machineOn={
                        tools?.defaults[tool.name] ?? tool.enabledByDefault
                      }
                      onChange={(value) => void send("tools", tool.name, value)}
                    />
                  </SettingsRow>
                </li>
              ))}
            </SwitchGroup>
          ))}
        </div>
      </section>
      {skillList.length === 0 ? null : (
        <section aria-label="Skills" className="flex flex-col gap-2">
          <Heading
            title="Skills"
            on={skillList.filter(skillOn).length}
            of={skillList.length}
          />
          <div className="flex flex-col">
            {groupSkills(skillList).map((group) => (
              <SwitchGroup
                key={group.id}
                id={`project-skills:${group.id}`}
                title={group.title}
                on={group.skills.filter(skillOn).length}
                of={group.skills.length}
                label={`${group.title} skills`}
                switchLabel={`All ${group.title} skills`}
                bare
                onToggle={(checked) =>
                  void send(
                    "skills",
                    Object.fromEntries(
                      group.skills.map((skill) => [skill.name, checked]),
                    ),
                  )
                }
              >
                {group.skills.map((skill) => (
                  <li key={skill.path}>
                    <SettingsRow label={skill.name} indent>
                      <Switches
                        label={skill.name}
                        own={project.skills?.[skill.name]}
                        machineOn={skill.enabled}
                        onChange={(value) =>
                          void send("skills", skill.name, value)
                        }
                      />
                    </SettingsRow>
                  </li>
                ))}
              </SwitchGroup>
            ))}
          </div>
        </section>
      )}
      {agentList.length === 0 ? null : (
        <section aria-label="Agents" className="flex flex-col gap-2">
          <Heading
            title="Agents"
            on={agentList.filter(agentOn).length}
            of={agentList.length}
          />
          <div className="flex flex-col">
            {agentList.map((agent) => (
              <SettingsRow key={agent.path} label={agent.name} indent>
                <Switches
                  label={agent.name}
                  own={project.agents?.[agent.name]}
                  machineOn={agent.enabled}
                  onChange={(value) => void send("agents", agent.name, value)}
                />
              </SettingsRow>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** A section's heading with how many of its switches are on for this project. */
function Heading({ title, on, of }: { title: string; on: number; of: number }) {
  return (
    <h3 className="flex items-baseline gap-2 text-sm font-semibold">
      {title}
      <span className="text-xs font-normal text-muted-foreground tabular-nums">
        {on} of {of} on
      </span>
    </h3>
  );
}
