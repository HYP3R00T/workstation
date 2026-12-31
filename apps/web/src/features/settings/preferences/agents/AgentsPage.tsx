// Preferences › Agents, for every new conversation: Workstation's own profiles, the owner's files, Claude Code's, those of
// plugins, and any folder that was added, a section each, with the folders Core looks in. Typing `#name` makes a
// conversation one; skills and the `agent` tool start one as a child. The owner's files can be written, copied into and
// removed here; the rest are read-only. A new or edited agent opens in AgentEditor (a form, or the raw file). A plugin's
// has no switch (docs/develop/abilities.md). The design notes are in docs/develop/agents.md.

import type {
  AgentDefCatalog,
  AgentState,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  ErrorLine,
  FilterBox,
  IconButton,
  onePerPath,
  Section,
} from "@workstation/ui";
import { PlusIcon, RefreshCwIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { useSchedules } from "@/features/conversation/schedules/use-schedules.ts";
import { byPlace } from "@/features/settings/preferences/by-place.ts";
import {
  PlaceSection,
  PluginFolds,
} from "@/features/settings/preferences/PlaceSection.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useOpenEditor } from "@/state/drafts/drafts.ts";
import { AgentEditor, agentDraftKey } from "./AgentEditor.tsx";
import { AgentRow } from "./AgentRow.tsx";
import { AgentSchedule, canBeScheduled, workOf } from "./AgentSchedule.tsx";
import {
  type AgentForm,
  agentFile,
  NEW_AGENT,
  parseAgent,
} from "./agent-file.ts";

const PLACES = [
  {
    id: "workstation",
    title: "Yours",
    path: "~/Workstation/agents",
    info: "One Markdown file each, for both programs. Type #name to use one. Skills can name one too, and agents choose by the description. One with a schedule starts by itself and reports to Athena.",
  },
  {
    id: "shared",
    title: "Shared",
    path: "~/.agents/agents",
    info: "Yours too, where other agent programs may read them.",
  },
  {
    id: "claude",
    title: "Claude Code",
    path: "~/.claude/agents",
    info: "Agents any Claude Code on this computer has.",
  },
  {
    id: "plugins",
    title: "From plugins",
    info: "On and off with their plugin.",
  },
] as const;

/** A definition's file as text, rebuilt from its fields. */
function agentText(agent: AgentState): string {
  const lines = [
    "---",
    `name: ${agent.name}`,
    `description: ${agent.description}`,
    ...(agent.role === "coordinator" ? ["role: coordinator"] : []),
    ...(agent.tools === undefined ? [] : [`tools: ${agent.tools.join(", ")}`]),
    ...(agent.model === undefined ? [] : [`model: ${agent.model}`]),
    ...(agent.skills === undefined
      ? []
      : [`skills: ${agent.skills.join(", ")}`]),
    ...(agent.mode === undefined ? [] : [`mode: ${agent.mode}`]),
    ...(agent.tone === undefined ? [] : [`tone: ${agent.tone}`]),
    ...(agent.avatar === undefined ? [] : [`avatar: ${agent.avatar}`]),
    ...(agent.color === undefined ? [] : [`color: ${agent.color}`]),
    ...(agent.effort === undefined ? [] : [`effort: ${agent.effort}`]),
    ...(agent.maxTurns === undefined ? [] : [`maxTurns: ${agent.maxTurns}`]),
    ...(agent.disallowedTools === undefined
      ? []
      : [`disallowedTools: ${agent.disallowedTools.join(", ")}`]),
    ...(agent.on === undefined ? [] : [`on: ${agent.on.join(", ")}`]),
    ...(agent.off === undefined ? [] : [`off: ${agent.off.join(", ")}`]),
    ...(agent.agents === undefined
      ? []
      : [`agents: ${agent.agents.join(", ")}`]),
    ...(agent.workers === undefined ? [] : [`workers: ${agent.workers}`]),
    "---",
    "",
    agent.instructions,
    "",
  ];
  return lines.join("\n");
}

/** The editor's starting form for an agent. */
const formOf = (agent: AgentState): AgentForm => {
  const parsed = parseAgent(agentText(agent));
  return typeof parsed === "string" ? NEW_AGENT : parsed;
};

export function AgentsPage({
  state,
  workspace,
  onTab,
}: {
  /** The providers, for the model choices. */
  state: ProviderState | undefined;
  /** Which agents work for Athena, and in which conversation. */
  workspace: Workspace | undefined;
  /** Opens another Preferences page: Athena's, from her profile. */
  onTab: (tab: PreferenceTab) => void;
}) {
  const {
    value: catalog,
    failed: unread,
    reload,
  } = useFetched<AgentDefCatalog>("/api/agent-defs");
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useOpenEditor<{
    form: AgentForm;
    existing?: string | undefined;
  }>("agent.open", ({ form, existing }) => agentDraftKey(form, existing));
  const [filter, setFilter] = useState("");
  const schedules = useSchedules();

  const run = async (method: string, path: string, body?: unknown) => {
    setError(undefined);
    const failed = await call(method, path, body);
    if (failed !== undefined) setError(failed);
    reload();
    return failed === undefined;
  };

  const needle = filter.trim().toLowerCase();
  const everything = catalog?.agents ?? [];
  const matches = (agent: AgentState) =>
    needle === "" ||
    agent.name.toLowerCase().includes(needle) ||
    agent.description.toLowerCase().includes(needle);
  // Workstation's own profiles are one list, the agents found on the machine another.
  const builtin = everything.filter(
    (agent) => agent.scope === "builtin" && matches(agent),
  );
  const all = everything.filter((agent) => agent.scope !== "builtin");
  const agents = all.filter(matches);
  const roots = (catalog?.roots ?? []).filter(
    (root) =>
      root.scope !== "plugin" &&
      (root.exists || root.scope === "user" || root.custom),
  );
  const places = byPlace(
    agents,
    ({ path, label }) => ({
      label,
      path: roots.find((root) => path.startsWith(`${root.path}/`))?.path ?? "",
    }),
    PLACES,
    needle === "" ? ["workstation"] : [],
  );
  const addRoot = async (path: string) => {
    setError(undefined);
    const failed = await call("PUT", "/api/agent-defs/roots", { add: path });
    reload();
    return failed;
  };

  const row = (agent: AgentState) => (
    <AgentRow
      key={agent.path}
      agent={agent}
      providers={state}
      scheduled={workOf(agent, workspace, schedules.schedules).schedules.find(
        ({ enabled }) => enabled,
      )}
      schedule={
        canBeScheduled(agent) ? (
          <AgentSchedule
            agent={agent}
            workspace={workspace}
            store={schedules}
          />
        ) : undefined
      }
      onModel={(model) =>
        void run("PUT", "/api/agent-defs", {
          name: agent.name,
          text: agentFile({ ...formOf(agent), model: model ?? "" }),
        })
      }
      onEdit={() => setEditing({ form: formOf(agent), existing: agent.name })}
      onCopy={() => setEditing({ form: formOf(agent), existing: undefined })}
      onToggle={(value) =>
        void run("PUT", "/api/agent-defs/switches", {
          agents: { [agent.name]: value },
        })
      }
      onRemove={() =>
        void run(
          "DELETE",
          `/api/agent-defs?name=${encodeURIComponent(agent.name)}`,
        )
      }
    />
  );
  if (editing !== undefined)
    return (
      <AgentEditor
        start={editing.form}
        existing={editing.existing}
        providers={state}
        onSave={(name, text) => run("PUT", "/api/agent-defs", { name, text })}
        onClose={() => setEditing(undefined)}
      />
    );
  return (
    <div className="flex flex-col gap-6 py-2">
      <div className="flex h-9 items-center justify-end gap-1 pb-1">
        <FilterBox label="Filter agents" value={filter} onChange={setFilter} />
        <IconButton
          label="New agent"
          onClick={() => setEditing({ form: NEW_AGENT, existing: undefined })}
        >
          <PlusIcon />
        </IconButton>
      </div>
      {unread && error === undefined ? (
        <ErrorLine className="px-2">Core did not answer.</ErrorLine>
      ) : null}
      <ErrorLine className="px-2">{error}</ErrorLine>
      <Section
        foldId="agents-builtin"
        title="Workstation's own"
        info="The agents Workstation comes with: Athena, a project's Lead (coordinator), and a worker. Copy one to change it: your file of the same name replaces it."
        count={builtin.length}
        countLabel="agents"
      >
        {builtin.map((agent) => (
          <AgentRow
            key={agent.path}
            agent={agent}
            providers={state}
            onModel={() => undefined}
            onEdit={() => undefined}
            onCopy={() =>
              setEditing({ form: formOf(agent), existing: undefined })
            }
            onToggle={() => undefined}
            onRemove={() => undefined}
            {...(agent.name === "athena"
              ? { onAthena: () => onTab("coordinator") }
              : {})}
          />
        ))}
      </Section>
      {catalog !== undefined && needle !== "" && agents.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">No agents found.</p>
      ) : null}
      {catalog === undefined
        ? null
        : places.map((place) => {
            const usable = place.items.filter(
              (agent) => agent.status === "ok" && agent.plugin === undefined,
            );
            return (
              <PlaceSection
                key={`${place.id}${needle === "" ? "" : ":looking"}`}
                id="agents"
                place={place}
                looking={needle !== ""}
                {...(usable.length === 0
                  ? {}
                  : {
                      count: `${usable.filter((agent) => agent.enabled).length}/${usable.length}`,
                      countLabel: "agents switched on",
                    })}
              >
                {place.id === "plugins" ? (
                  <PluginFolds
                    items={place.items}
                    one="agent"
                    isOff={(agent) => !agent.enabled}
                    looking={needle !== ""}
                  >
                    {(some) => some.map(row)}
                  </PluginFolds>
                ) : (
                  place.items.map(row)
                )}
              </PlaceSection>
            );
          })}
      <Section
        foldId="agents"
        startOpen={false}
        title="Folders"
        count={`${roots.filter((root) => root.active).length}/${roots.length}`}
        countLabel="Folders that are read"
        actions={
          <>
            {(catalog?.removedRoots ?? 0) > 0 ? (
              <IconButton
                label="Restore removed"
                onClick={() =>
                  void run("PUT", "/api/agent-defs/roots", { restore: true })
                }
              >
                <RotateCcwIcon />
              </IconButton>
            ) : null}
            <IconButton
              label="Look for agents again"
              onClick={() => void run("POST", "/api/agent-defs/refresh")}
            >
              <RefreshCwIcon />
            </IconButton>
          </>
        }
      >
        <AppFolders
          folders={roots.map((root) => ({
            path: root.path,
            label: root.label,
            exists: root.exists,
            count: root.count,
            active: root.active,
          }))}
          onSwitch={(path, on) =>
            void run("PUT", "/api/agent-defs/roots", { roots: { [path]: on } })
          }
          onAdd={onePerPath(addRoot)}
          onRemove={(path) =>
            void run("PUT", "/api/agent-defs/roots", { remove: path })
          }
          countLabel="agents found"
        />
      </Section>
    </div>
  );
}
