// The right sidebar's setup of the conversation in the main area, in folding one-line sections: its folder, how full
// its context is and where it goes, its tools by group, its skills, the instructions it gets, and hooks when one is
// on. A new conversation not sent yet shows the tools and skills it will start with, and switching them there changes
// its project's (or, outside projects, every new conversation's). The design note is
// docs/discovery/advanced-controls-skills-workflows.md, section 2.

import type {
  AgentDefCatalog,
  ConversationSetup,
  Project,
  SetTools,
  SkillCatalog,
  ToolCatalog,
  ToolState,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { ListRow, SwitchGroup } from "@workstation/ui";
import { useCallback, useEffect, useState } from "react";
import { UsageChip } from "@/features/chat/UsageChip.tsx";
import { ContextTab } from "@/features/panel/ContextTab.tsx";
import { call } from "@/lib/api.ts";
import { AgentsSection } from "./AgentsSection.tsx";
import { FinalPromptButton } from "./FinalPrompt.tsx";
import { SetupSection } from "./SetupSection.tsx";
import { SkillsSection } from "./SkillsSection.tsx";
import { toolGroupIcon } from "./tool-icons.ts";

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
  const [setup, setSetup] = useState<ConversationSetup>();
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [skillCatalog, setSkillCatalog] = useState<SkillCatalog>();
  const [agentCatalog, setAgentCatalog] = useState<AgentDefCatalog>();
  const [error, setError] = useState<string>();
  const id = target.kind === "conversation" ? target.id : undefined;
  const busy = target.kind === "conversation" && target.busy;
  const draftProject = target.kind === "draft" ? target.project : undefined;
  /** Bumped to read the setup again after an edit here. */
  const [reads, setReads] = useState(0);
  const reload = useCallback(() => setReads((count) => count + 1), []);

  // Read again when the workspace changes (a project's tools or folders) and when an answer ends (its context).
  // biome-ignore lint/correctness/useExhaustiveDependencies: workspace, busy and reads are the reasons to read again
  useEffect(() => {
    let current = true;
    const read = <T,>(path: string, use: (body: T) => void) =>
      void fetch(path)
        .then((response) => (response.ok ? response.json() : undefined))
        .then((body: T | undefined) => {
          if (current && body !== undefined) use(body);
        })
        .catch(() => undefined);
    if (id === undefined) {
      setSetup(undefined);
      read<ToolCatalog>("/api/tools", setCatalog);
      read<SkillCatalog>(
        draftProject === undefined
          ? "/api/skills"
          : `/api/skills?project=${draftProject.id}`,
        setSkillCatalog,
      );
      read<AgentDefCatalog>(
        draftProject === undefined
          ? "/api/agent-defs"
          : `/api/agent-defs?project=${draftProject.id}`,
        setAgentCatalog,
      );
    } else read<ConversationSetup>(`/api/conversations/${id}/setup`, setSetup);
    return () => {
      current = false;
    };
  }, [id, draftProject?.id, workspace, busy, reads]);

  /** Sends a change of switches to the conversation, or, for a new one, to its project or the defaults. */
  const send = useCallback(
    async (
      kind: "tools" | "skills" | "agents",
      change: Record<string, boolean | null>,
    ) => {
      setError(undefined);
      const what = kind;
      if (id !== undefined) {
        const response = await fetch(`/api/conversations/${id}/${kind}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ [kind]: change }),
        }).catch(() => undefined);
        if (response?.ok)
          setSetup((await response.json()) as ConversationSetup);
        else setError(`The ${what} could not be changed.`);
        return;
      }
      const failed = await call(
        "PUT",
        draftProject === undefined
          ? kind === "agents"
            ? "/api/agent-defs/switches"
            : `/api/${kind}`
          : `/api/projects/${draftProject.id}/${kind}`,
        { [kind]: change },
      );
      if (failed !== undefined) setError(failed);
      else if (kind === "skills" || kind === "agents") reload();
      else if (draftProject === undefined)
        setCatalog((current) =>
          current === undefined
            ? current
            : {
                ...current,
                defaults: Object.fromEntries(
                  Object.entries({ ...current.defaults, ...change }).filter(
                    (entry): entry is [string, boolean] => entry[1] !== null,
                  ),
                ),
              },
        );
    },
    [id, draftProject, reload],
  );
  const change = useCallback(
    (tools: SetTools["tools"]) => send("tools", tools),
    [send],
  );

  const stored = workspace?.conversations.find((item) => item.id === id);
  const isCoordinator =
    id !== undefined &&
    (id === workspace?.coordinator || stored?.coordinatorOf !== undefined);
  const rawGroups =
    setup?.groups ??
    (catalog === undefined ? undefined : draftGroups(catalog, draftProject));
  const groups = rawGroups?.filter(
    (group) => isCoordinator || group.id !== "admin",
  );
  const tools = groups?.flatMap((group) => group.tools) ?? [];
  const toolsOn = tools.filter(
    (tool) => tool.enabled && tool.unavailable === undefined,
  ).length;
  const skills = setup?.skills ?? skillCatalog?.skills;
  const agents = setup?.agents ?? agentCatalog?.agents;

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

      <SetupSection
        id="tools"
        title="Tools"
        summary={tools.length === 0 ? "—" : `${toolsOn}/${tools.length}`}
      >
        {groups?.map((group) => (
          <ToolGroupRow key={group.id} group={group} onChange={change} />
        ))}
      </SetupSection>

      {skills === undefined ? null : (
        <SkillsSection
          skills={skills}
          onChange={(change) => void send("skills", change)}
        />
      )}

      {agents === undefined ? null : (
        <AgentsSection
          agents={agents}
          onChange={(change) => void send("agents", change)}
        />
      )}

      {error === undefined ? null : (
        <p className="px-1 text-xs text-destructive">{error}</p>
      )}
    </div>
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
          enabled: own ?? fallback ?? tool.enabledByDefault,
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

function ToolGroupRow({
  group,
  onChange,
}: {
  group: Group;
  onChange: (tools: SetTools["tools"]) => Promise<void>;
}) {
  const on = group.tools.filter((tool) => tool.enabled).length;
  const unavailable = group.tools.every(
    (tool) => tool.unavailable !== undefined,
  );
  const set = (tools: ToolState[], enabled: boolean) =>
    void onChange(
      Object.fromEntries(tools.map((tool) => [tool.name, enabled])),
    );
  const Icon = toolGroupIcon(group.id);
  const reason = group.tools[0]?.unavailable;
  return (
    <SwitchGroup
      id={`tools:${group.id}`}
      title={group.name}
      icon={<Icon />}
      on={on}
      of={group.tools.length}
      label={`${group.name} tools`}
      switchLabel={`All ${group.name} tools`}
      hint={unavailable ? reason : group.description}
      muted={unavailable}
      onToggle={(checked) => set(group.tools, checked)}
    >
      {group.tools.map((tool) => (
        <ListRow
          key={tool.name}
          indent={1}
          title={tool.label}
          muted={tool.unavailable !== undefined}
          hint={
            tool.unavailable === undefined
              ? tool.description
              : `${tool.description}\n\n${tool.unavailable}`
          }
          switchProps={{
            checked: tool.enabled,
            label: tool.label,
            onChange: (checked) => set([tool], checked),
          }}
        />
      ))}
    </SwitchGroup>
  );
}
