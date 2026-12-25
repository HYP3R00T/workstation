// A project's connections, tools, skills, agents and hooks, a section each. What is for every project follows the machine's switch
// ("Machine (On)") until the project sets its own; what came with the project's folder has a plain switch, and says so
// when it takes the place of one for every project. The machine's are in Preferences; a conversation can still override
// them for itself in the sidebar.

import type {
  AgentDefCatalog,
  HookInfo,
  HookList,
  Project,
  SkillCatalog,
  ToolCatalog,
} from "@workstation/protocol";
import { mayRun, onByDefault } from "@workstation/protocol";
import { Badge, ErrorLine, Hint } from "@workstation/ui";
import { type ReactNode, useState } from "react";
import {
  agentItems,
  skillItems,
  toolItems,
} from "@/features/switches/groups.tsx";
import { HookFile } from "@/features/switches/HookFile.tsx";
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
import { ToolDetails } from "@/features/switches/ToolDetails.tsx";
import { ConnectionsSection } from "@/features/uses/ConnectionsSection.tsx";
import { ServicesSection } from "@/features/uses/ServicesSection.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useOnClaudeCode } from "@/state/mode.ts";

/** What this project gets: its own switch where it has one, the machine's otherwise. */
const look = (own: boolean | undefined, machine: boolean) => ({
  on: own ?? machine,
  follow: { own, machine },
});

type Named = { path: string; scope: string; shadowedBy?: string | undefined };

/** One found in a folder: how it is switched here, and what it takes the place of. */
function placed(
  item: Named,
  all: readonly Named[],
  own: boolean | undefined,
  machine: boolean,
): Pick<SwitchItem, "on" | "follow" | "row"> {
  const replaces = all.find((other) => other.shadowedBy === item.path);
  return {
    ...(item.scope === "project" ? { on: own ?? machine } : look(own, machine)),
    ...(replaces === undefined
      ? {}
      : { row: { status: <Replaces path={replaces.path} /> } }),
  };
}

function Replaces({ path }: { path: string }) {
  return (
    <Hint label={path} render={<Badge variant="secondary" />}>
      Replaces
    </Hint>
  );
}

export function ProjectToolsSkills({ project }: { project: Project }) {
  // The machine's own: what a project without its own switches gets.
  const { value: tools, reload } = useFetched<ToolCatalog>("/api/tools");
  const skills = useFetched<SkillCatalog>(
    `/api/skills?project=${project.id}`,
  ).value;
  const agents = useFetched<AgentDefCatalog>(
    `/api/agent-defs?project=${project.id}`,
  ).value;
  const hooks = useFetched<HookList>(`/api/hooks?project=${project.id}`, 5000);
  const [error, setError] = useState<string>();
  const onClaudeCode = useOnClaudeCode();
  const change = (kind: SwitchKind) => (values: SwitchChange) =>
    void setSwitches({ at: "project", id: project.id }, kind, values).then(
      setError,
    );
  // Groups only coordinators have are not switches of a project, and another project's own tools are not here.
  const groupsHere = (tools?.groups ?? []).filter(
    (group) =>
      group.scope === undefined &&
      (group.only !== true || group.projectId === project.id),
  );
  const ownTools = groupsHere
    .filter((group) => group.only === true)
    .flatMap((group) => group.tools.filter(mayRun));
  const toolGroups = toolItems(
    groupsHere.map((group) => ({
      ...group,
      // One that this project's own takes the place of has no switch of its own.
      tools: group.tools.filter(
        (tool) =>
          group.only === true ||
          !ownTools.some((own) => own.name === tool.name),
      ),
    })),
    (tool, group) => {
      const own = project.tools?.[tool.name];
      const machine =
        tools?.defaults[tool.name] ?? onByDefault(tool, group, project.id);
      if (tool.made === undefined || (mayRun(tool) && group.only !== true))
        return look(own, machine);
      return {
        on: mayRun(tool) && (own ?? machine),
        fixed: !mayRun(tool),
        row: {
          ...(mayRun(tool)
            ? {}
            : { status: <Badge variant="secondary">Waits for you</Badge> }),
          children: <ToolDetails tool={tool} onChanged={reload} />,
        },
      };
    },
  );
  const skillGroups = skillItems(
    (skills?.skills ?? []).filter(switchable),
    (skill) =>
      placed(
        skill,
        skills?.skills ?? [],
        project.skills?.[skill.name],
        skills?.defaults[skill.name] ?? true,
      ),
  );
  const agentRows = agentItems(agents?.agents ?? [], (agent) =>
    placed(
      agent,
      agents?.agents ?? [],
      project.agents?.[agent.name],
      agents?.defaults[agent.name] ?? true,
    ),
  );
  const allHooks = hooks.value?.hooks ?? [];
  const hookRows = allHooks
    .filter(
      (hook) => hook.problem === undefined && hook.replacedBy === undefined,
    )
    .map((hook) => hookItem(hook, allHooks, project));
  const switchHook = (values: SwitchChange) => {
    for (const [key, on] of Object.entries(values)) {
      const hook = allHooks.find((item) => item.key === key);
      if (hook === undefined) continue;
      const body = { key, hash: hook.hash, on, project: project.id };
      void call("PUT", "/api/hooks/switch", body).then((problem) => {
        setError(problem);
        hooks.reload();
      });
    }
  };
  return (
    <>
      <ErrorLine className="text-sm">{error}</ErrorLine>
      {onClaudeCode ? (
        <ConnectionsSection project={project} />
      ) : (
        <ServicesSection project={project.id} onChanged={reload} />
      )}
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
      {hookRows.length === 0 ? null : (
        <Switched title="Hooks" items={hookRows}>
          <div className="flex flex-col">
            <SwitchRows items={hookRows} onChange={switchHook} />
          </div>
        </Switched>
      )}
    </>
  );
}

/** A hook's row opens to its file: switching it on agrees to what it says there. */
function hookItem(
  hook: HookInfo,
  all: readonly HookInfo[],
  project: Project,
): SwitchItem {
  const replaces = all.find((other) => other.replacedBy === hook.path);
  const own = project.hooks?.[hook.name];
  const here = hook.key.startsWith("project:");
  return {
    name: hook.key,
    label: hook.name,
    on: hook.state === "on",
    ...(here ? {} : { follow: { own, machine: hook.everywhere === true } }),
    row: {
      hint: hook.description,
      status: (
        <>
          {replaces === undefined ? null : <Replaces path={replaces.path} />}
          {hook.when === undefined ? null : (
            <Badge variant="secondary">{hook.when}</Badge>
          )}
        </>
      ),
      children: <HookFile hook={hook} />,
    },
  };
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
