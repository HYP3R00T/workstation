// The right sidebar's setup of the conversation in the main area, in folding one-line sections: its folder, how full
// its context is and where it goes, its tools by group, its skills, the instructions it gets, and hooks when one is
// on. A new conversation not sent yet shows the tools and skills it will start with, and switching them there changes
// its project's (or, outside projects, every new conversation's). The design note is
// docs/designs/agents.md

import type {
  AgentDefCatalog,
  AgentState,
  ConversationSetup,
  Project,
  SkillCatalog,
  SkillState,
  ToolCatalog,
  ToolState,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { onByDefault } from "@workstation/protocol";
import { ErrorLine } from "@workstation/ui";
import { type ReactNode, useMemo, useState } from "react";
import { UsageChip } from "@/features/chat/UsageChip.tsx";
import {
  agentItems,
  skillItems,
  toolItems,
} from "@/features/switches/groups.tsx";
import { SwitchList, SwitchRows } from "@/features/switches/SwitchList.tsx";
import { switchable } from "@/features/switches/skill-groups.ts";
import {
  type SwitchChange,
  type SwitchKind,
  type SwitchLevel,
  setSwitches,
} from "@/features/switches/switches.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { workspaceApi } from "@/state/workspace.ts";
import { compact } from "./ContextBreakdown.tsx";
import { ContextTab } from "./ContextTab.tsx";
import { FinalPromptButton } from "./FinalPrompt.tsx";
import { MayChange } from "./MayChange.tsx";
import { SetupSection } from "./SetupSection.tsx";

/** What the main area shows: a conversation, or a new one in a project (or none) that is not sent yet. */
export type SetupTarget =
  | { kind: "conversation"; id: number; busy: boolean }
  | { kind: "draft"; project: Project | undefined };

type Group = ConversationSetup["groups"][number];

export function SetupPanel({
  target,
  workspace,
  usage,
}: {
  target: SetupTarget;
  workspace: Workspace | undefined;
  /** What the conversation has spent, for the header. */
  usage?: UsageSummary | undefined;
}) {
  const [error, setError] = useState<string>();
  const id = target.kind === "conversation" ? target.id : undefined;
  const busy = target.kind === "conversation" && target.busy;
  const draft = target.kind === "draft";
  const project = draft ? target.project : undefined;
  // Read again when the workspace changes (a project's tools or folders) and when an answer ends (its context).
  const again = useMemo(() => ({ workspace, busy }), [workspace, busy]);
  const scope = project === undefined ? "" : `?project=${project.id}`;
  const setup = useFetched<ConversationSetup>(
    draft ? undefined : `/api/conversations/${id}/setup`,
    0,
    again,
  );
  const catalog = useFetched<ToolCatalog>(
    draft ? "/api/tools" : undefined,
    0,
    again,
  );
  const skillCatalog = useFetched<SkillCatalog>(
    draft ? `/api/skills${scope}` : undefined,
    0,
    again,
  );
  const agentCatalog = useFetched<AgentDefCatalog>(
    draft ? `/api/agent-defs${scope}` : undefined,
    0,
    again,
  );

  /** A change goes to the conversation, or, for a new one, to its project or the machine. */
  const level: SwitchLevel =
    id !== undefined
      ? { at: "conversation", id }
      : project !== undefined
        ? { at: "project", id: project.id }
        : { at: "machine" };
  const change = async (kind: SwitchKind, values: SwitchChange) => {
    setError(await setSwitches(level, kind, values));
    for (const read of [setup, catalog, skillCatalog, agentCatalog])
      read.reload();
  };

  const stored = workspace?.conversations.find((item) => item.id === id);
  const isCoordinator =
    id !== undefined &&
    (id === workspace?.coordinator || stored?.coordinatorOf !== undefined);
  const groups = (
    setup.value?.groups ??
    (catalog.value === undefined ? [] : draftGroups(catalog.value, project))
  ).filter((group) => isCoordinator || group.id !== "admin");
  const tools = groups.flatMap((group) => group.tools);
  const toolsOn = tools.filter(
    (tool) => tool.enabled && tool.unavailable === undefined,
  ).length;
  const skills = (setup.value?.skills ?? skillCatalog.value?.skills)?.filter(
    (skill) => skill.status === "ok",
  );
  const agents = setup.value?.agents ?? agentCatalog.value?.agents;

  return (
    <div className="flex flex-col gap-5 px-3 pt-3 pb-6 text-sm">
      {usage === undefined && id === undefined ? null : (
        <header className="flex h-7 items-center justify-between gap-2 px-1">
          {usage === undefined ? <span /> : <UsageChip usage={usage} />}
          {id === undefined ? null : <FinalPromptButton id={id} />}
        </header>
      )}

      {id === undefined ? null : (
        <ContextTab conversationId={id} workspace={workspace} usage={usage} />
      )}

      {id === undefined ? null : (
        <MayChange
          places={setup.value?.mayChange ?? []}
          onTakeBack={(path) =>
            void workspaceApi.takeBack(id, path).then((problem) => {
              setError(problem);
              setup.reload();
            })
          }
        />
      )}

      <SetupSection
        id="tools"
        title="Tools"
        summary={tools.length === 0 ? "—" : `${toolsOn}/${tools.length}`}
      >
        <SwitchList
          id="tools"
          noun="tools"
          groups={toolItems(groups, (tool) => ({
            on: tool.enabled,
            row: {
              muted: tool.unavailable !== undefined,
              hint:
                tool.unavailable === undefined
                  ? tool.description
                  : `${tool.description}\n\n${tool.unavailable}`,
            },
          })).map((group, index) => {
            const own = groups[index]?.tools ?? [];
            return own.every((tool) => tool.unavailable !== undefined)
              ? { ...group, muted: true, hint: own[0]?.unavailable }
              : group;
          })}
          onChange={(values) => void change("tools", values)}
        />
      </SetupSection>

      {skills === undefined ? null : (
        <SwitchSection
          id="skills"
          title="Skills"
          items={skills.filter(switchable).map((skill) => skill.enabled)}
        >
          <SwitchList
            id="skills"
            noun="skills"
            groups={skillItems(skills, (skill) => ({
              on: skill.enabled && skill.modelInvocable,
              row: {
                muted: skill.dropped === true || !skill.modelInvocable,
                hint: [skill.description, skillCost(skill), skill.path].join(
                  "\n\n",
                ),
              },
            }))}
            onChange={(values) => void change("skills", values)}
          />
        </SwitchSection>
      )}

      {agents === undefined ? null : (
        <AgentSwitches
          agents={agents}
          onChange={(values) => void change("agents", values)}
        />
      )}

      <ErrorLine className="px-1">{error}</ErrorLine>
    </div>
  );
}

/** What a skill costs in the prompt, or why it is not in it. */
function skillCost(skill: SkillState): string {
  if (!skill.modelInvocable) return `Only with $${skill.name}`;
  if (skill.dropped === true) return "Found by searching";
  return `~${compact.format(skill.listingTokens)} tokens listed`;
}

/** An agent that is off cannot be reached with `#name` or by delegation here. */
function AgentSwitches({
  agents,
  onChange,
}: {
  agents: readonly AgentState[];
  onChange: (change: SwitchChange) => void;
}) {
  const items = agentItems(agents, (agent) => ({
    on: agent.enabled,
    row: { hint: [agent.description, agent.path].join("\n\n") },
  }));
  return (
    <SwitchSection
      id="agents"
      title="Agents"
      items={items.map((item) => item.on)}
    >
      <SwitchRows items={items} onChange={onChange} />
    </SwitchSection>
  );
}

/** A section shut at first, with how many of its switches are on. */
function SwitchSection({
  id,
  title,
  items,
  children,
}: {
  id: string;
  title: string;
  /** Whether each is on. */
  items: readonly boolean[];
  children: ReactNode;
}) {
  const on = items.filter(Boolean).length;
  return (
    <SetupSection
      defaultOpen={false}
      id={id}
      title={title}
      summary={items.length === 0 ? "—" : `${on}/${items.length}`}
    >
      {items.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">None found.</p>
      ) : (
        children
      )}
    </SetupSection>
  );
}

/** A new conversation's tools: each tool's own default, then the defaults' switches, then its project's. */
function draftGroups(
  catalog: ToolCatalog,
  project: Project | undefined,
): Group[] {
  // The admin tools are a conversation's own switch, off by default, so a draft has none.
  return catalog.groups
    .filter((group) => group.scope === undefined)
    .map((group) => ({
      ...group,
      tools: group.tools.map((tool): ToolState => {
        const own = project?.tools?.[tool.name];
        const fallback = catalog.defaults[tool.name];
        return {
          ...tool,
          enabled: own ?? fallback ?? onByDefault(tool, group, project?.id),
          source:
            own !== undefined
              ? "project"
              : fallback !== undefined
                ? "defaults"
                : "tool",
          ...(group.needsFolder && project === undefined
            ? { unavailable: "Needs a project folder" }
            : {}),
        };
      }),
    }));
}
