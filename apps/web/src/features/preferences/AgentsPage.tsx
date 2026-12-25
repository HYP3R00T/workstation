// Preferences › Agents: the named agents Core found (`.agents/agents`, and the read-only `.claude` and plugin folders
// Advanced can switch off) with a switch for each, for every new conversation. Typing `#name` makes a conversation one;
// skills and the `agent` tool start one as a child. The owner's files can be written, copied into and
// removed here; the rest are read-only. Folders can be added. A new or edited agent
// opens in AgentEditor (a form, or the raw file). Project switches live on the project's settings page. The design notes
// are in docs/designs/agents.md.

import type {
  AgentDefCatalog,
  AgentState,
  ProviderState,
} from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import {
  ErrorLine,
  FilterBox,
  IconButton,
  onePerPath,
  Section,
  SettingSelect,
  SettingsRow,
} from "@workstation/ui";
import { PlusIcon, RefreshCwIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { startChoices } from "@/features/agents/start-choices.ts";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useOpenEditor } from "@/state/drafts.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { AgentEditor, agentDraftKey } from "./AgentEditor.tsx";
import { AgentRow } from "./AgentRow.tsx";
import {
  type AgentForm,
  agentFile,
  NEW_AGENT,
  parseAgent,
} from "./agent-file.ts";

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
    ...(agent.maxTurns === undefined ? [] : [`maxTurns: ${agent.maxTurns}`]),
    ...(agent.disallowedTools === undefined
      ? []
      : [`disallowedTools: ${agent.disallowedTools.join(", ")}`]),
    ...(agent.on === undefined ? [] : [`on: ${agent.on.join(", ")}`]),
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
  onTab,
}: {
  /** The providers, for the model choices. */
  state: ProviderState | undefined;
  /** Opens another Preferences page: Athena's, from her profile. */
  onTab: (tab: PreferenceTab) => void;
}) {
  const {
    value: catalog,
    failed: unread,
    reload,
  } = useFetched<AgentDefCatalog>("/api/agent-defs");
  const [error, setError] = useState<string>();
  const onClaudeCode = useOnClaudeCode();
  const [editing, setEditing] = useOpenEditor<{
    form: AgentForm;
    existing?: string | undefined;
  }>("agent.open", ({ form, existing }) => agentDraftKey(form, existing));
  const [filter, setFilter] = useState("");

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
    (root) => root.exists || root.scope === "user" || root.custom,
  );
  const found = all.filter((agent) => agent.status === "ok").length;
  const enabledCount = all.filter(
    (agent) => agent.enabled && agent.status === "ok",
  ).length;
  const addRoot = async (path: string) => {
    setError(undefined);
    const failed = await call("PUT", "/api/agent-defs/roots", { add: path });
    reload();
    return failed;
  };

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
        info="The profiles Workstation gives a conversation by what it is: Athena, a project's Lead (coordinator), and a worker. Copy one to change it: your file of the same name replaces it."
        count={builtin.length}
        countLabel="profiles"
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
      <Section
        foldId="agents-list"
        title="Your agents"
        info={
          onClaudeCode
            ? "Agents found on this machine. Type #name to make a conversation one."
            : "Agents found on this machine. Type #name to make a conversation one, or let a conversation hand work to one. Athena and Leads read each description to decide who gets the work."
        }
        count={`${enabledCount}/${found}`}
        countLabel="agents found, and how many are switched on"
      >
        <SettingsRow
          label="New conversations start as"
          info="The agent every new conversation starts as, unless its project says otherwise. It is a starting point: type #name in a conversation to change it, or # alone to drop it."
        >
          <SettingSelect
            label="New conversations start as"
            value={catalog?.startAs ?? "none"}
            items={[
              { value: "none", label: "No agent" },
              ...startChoices(catalog, catalog?.startAs),
            ]}
            onChange={(value) =>
              void run("PUT", "/api/agent-defs/switches", {
                agents: {},
                startAs: value === "none" ? null : value,
              })
            }
          />
        </SettingsRow>
        {catalog !== undefined && agents.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">No agents found.</p>
        ) : null}
        {agents.map((agent) => (
          <AgentRow
            key={agent.path}
            agent={agent}
            providers={state}
            onModel={(model) =>
              void run("PUT", "/api/agent-defs", {
                name: agent.name,
                text: agentFile({ ...formOf(agent), model: model ?? "" }),
              })
            }
            onEdit={() =>
              setEditing({ form: formOf(agent), existing: agent.name })
            }
            onCopy={() =>
              setEditing({ form: formOf(agent), existing: undefined })
            }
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
        ))}
      </Section>
      <Section
        foldId="agents"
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
