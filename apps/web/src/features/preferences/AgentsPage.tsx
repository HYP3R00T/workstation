// Preferences › Agents: the named agents Core found (`.agents/agents`, and the read-only `.claude` and plugin folders
// Advanced can switch off) with a switch for each, for every new conversation. Typing `#name` makes a conversation one;
// skills and the `subagent` tool start one as a child. Files in `~/.agents/agents` can be written, copied into and
// removed here; the rest are read-only. Folders can be added, and the delegation order sits below. A new or edited agent
// opens in AgentEditor (a form, or the raw file). Project switches live on the project's settings page. The design notes
// are docs/discovery/agents-registry-and-modes.md and settings-pages-redesign.md.
import type {
  AgentDefCatalog,
  AgentState,
  DelegationState,
  ProviderState,
} from "@workstation/protocol";
import {
  Badge,
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  ComingSoonBadge,
  ComingSoonRow,
  Hint,
  IconButton,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  ListRow,
  onePerPath,
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyPlusIcon,
  GripVerticalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { AgentFace } from "@/features/agents/AgentFace.tsx";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";
import { call } from "@/lib/api.ts";
import {
  AgentEditor,
  type AgentForm,
  agentFile,
  NEW_AGENT,
  parseAgent,
} from "./AgentEditor.tsx";

const SCOPES: Record<AgentState["scope"], string> = {
  project: "Project",
  user: "Yours",
  plugin: "Plugin",
  custom: "Added",
};

/** A definition's file as text, rebuilt from its fields. */
export function agentText(agent: AgentState): string {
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
    ...(agent.backends === undefined
      ? []
      : [`backends: ${agent.backends.join(", ")}`]),
    ...(agent.maxTurns === undefined ? [] : [`maxTurns: ${agent.maxTurns}`]),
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
}: {
  /** The providers, for the model choices. */
  state: ProviderState | undefined;
}) {
  const [catalog, setCatalog] = useState<AgentDefCatalog>();
  const [error, setError] = useState<string>();
  const [reads, setReads] = useState(0);
  const [editing, setEditing] = useState<{
    form: AgentForm;
    existing: string | undefined;
  }>();
  const [filter, setFilter] = useState("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: reads is the reason to read again
  useEffect(() => {
    let current = true;
    void fetch("/api/agent-defs")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: AgentDefCatalog | undefined) => {
        if (current && body !== undefined) setCatalog(body);
      })
      .catch(() => setError("Core did not answer."));
    return () => {
      current = false;
    };
  }, [reads]);
  const reload = useCallback(() => setReads((count) => count + 1), []);

  const run = async (method: string, path: string, body?: unknown) => {
    setError(undefined);
    const failed = await call(method, path, body);
    if (failed !== undefined) setError(failed);
    reload();
    return failed === undefined;
  };

  const needle = filter.trim().toLowerCase();
  const all = catalog?.agents ?? [];
  const agents = all.filter(
    (agent) =>
      needle === "" ||
      agent.name.toLowerCase().includes(needle) ||
      agent.description.toLowerCase().includes(needle),
  );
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
        <InputGroup className="h-7 w-44">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Filter agents"
            placeholder="Filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {filter === "" ? null : (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear filter"
                onClick={() => setFilter("")}
              >
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <IconButton
          label="New agent"
          onClick={() => setEditing({ form: NEW_AGENT, existing: undefined })}
        >
          <PlusIcon />
        </IconButton>
      </div>
      {error === undefined ? null : (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
      <p className="px-2 text-sm text-muted-foreground">
        Agents a conversation can hand work to. The routing model reads each
        description to decide where a message goes.
      </p>
      <Section
        title="Agents"
        count={
          enabledCount === found
            ? `${found} agents`
            : `${enabledCount} of ${found} on`
        }
        countLabel="agents found, and how many are switched on"
      >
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
        count={`${roots.filter((root) => root.active).length} of ${roots.length}`}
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
      <DelegationOrder />
      <Section
        title="Team presets"
        badge={<ComingSoonBadge />}
        line="A saved lead model plus its team, picked in one click from the model picker."
      >
        <SettingsGroup>
          <ComingSoonRow
            label="Presets"
            hint="Such as a lead on one model, reviews on another, workers on Codex."
            preview={
              <Button variant="outline" size="sm">
                <PlusIcon />
                New preset
              </Button>
            }
          />
        </SettingsGroup>
      </Section>
    </div>
  );
}

function AgentRow({
  agent,
  providers,
  onModel,
  onEdit,
  onCopy,
  onRemove,
  onToggle,
}: {
  agent: AgentState;
  providers: ProviderState | undefined;
  onModel: (model: string | null) => void;
  onEdit: () => void;
  onCopy: () => void;
  onRemove: () => void;
  onToggle: (value: boolean) => void;
}) {
  const usable = agent.status === "ok";
  const mine = agent.editable && agent.scope === "user";
  return (
    <ListRow
      icon={<AgentFace agent={agent} className="size-5" />}
      title={agent.name}
      hint={agent.description}
      label={`${agent.name} details`}
      muted={!usable}
      status={
        <>
          <Hint label={agent.label} render={<Badge variant="secondary" />}>
            {SCOPES[agent.scope]}
          </Hint>
          {agent.mode === "ask" ? (
            <Hint
              label="Always runs as a subagent"
              render={<Badge variant="secondary" />}
            >
              Ask
            </Hint>
          ) : null}
          {agent.role === "coordinator" ? (
            <Badge variant="secondary">Coordinator</Badge>
          ) : null}
          {usable ? null : (
            <Hint
              label={
                agent.status === "problem"
                  ? agent.problem
                  : `Shadowed by ${agent.shadowedBy}`
              }
              render={
                <Badge
                  variant={
                    agent.status === "problem" ? "destructive" : "secondary"
                  }
                />
              }
            >
              {agent.status === "problem" ? "Problem" : "Shadowed"}
            </Hint>
          )}
        </>
      }
      actions={
        mine ? (
          <>
            <IconButton label={`Edit ${agent.name}`} onClick={onEdit}>
              <PencilIcon />
            </IconButton>
            <IconButton
              danger
              label={`Delete ${agent.name}`}
              onClick={onRemove}
            >
              <Trash2Icon />
            </IconButton>
          </>
        ) : (
          <IconButton
            label={`Copy ${agent.name} to ~/.agents/agents`}
            onClick={onCopy}
          >
            <CopyPlusIcon />
          </IconButton>
        )
      }
      switchProps={{
        checked: agent.enabled && usable,
        disabled: !usable,
        onChange: onToggle,
        label: `${agent.name} in new conversations`,
      }}
    >
      <p className="text-xs text-foreground/80">{agent.description}</p>
      <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <dt>File</dt>
        <Hint label={agent.path} render={<dd className="truncate font-mono" />}>
          {agent.path}
        </Hint>
        <dt>Model</dt>
        <dd>{agent.model ?? "Same as the conversation"}</dd>
        <dt>Tools</dt>
        <dd>{agent.tools?.join(", ") ?? "All the caller has"}</dd>
        <dt>Mode</dt>
        <dd>
          {agent.mode === "ask"
            ? "Ask: #name runs it as a subagent"
            : "Be: #name makes the conversation this agent"}
        </dd>
        {agent.tone === undefined ? null : (
          <>
            <dt>Tone</dt>
            <dd>{agent.tone}</dd>
          </>
        )}
        {agent.skills === undefined ? null : (
          <>
            <dt>Skills</dt>
            <dd>{agent.skills.join(", ")}</dd>
          </>
        )}
        {agent.backends === undefined ? null : (
          <>
            <dt>Backends</dt>
            <dd>{agent.backends.join(" → ")}</dd>
          </>
        )}
      </dl>
      {mine ? (
        <div className="flex flex-col gap-1">
          <SettingsRow
            label="Model"
            hint="Only models in your picker, from providers you're signed in to. Empty: the same as the conversation."
          >
            <ModelSelect
              label={`${agent.name} model`}
              state={providers}
              value={agent.model ?? ""}
              none="Same as the conversation"
              onChange={onModel}
            />
          </SettingsRow>
          <ComingSoonRow
            label="Check work with"
            hint="An advisor model it asks before big decisions and before saying it is done."
            preview={
              <SettingSelect
                label="Check work with"
                value="nobody"
                items={[{ value: "nobody", label: "Nobody" }]}
                onChange={() => undefined}
              />
            }
          />
        </div>
      ) : null}
      <CodeBlock size="sm" aria-label={`${agent.name} instructions`}>
        <CodeBlockActions>
          <CodeBlockCopyButton
            value={agent.instructions}
            aria-label={`Copy ${agent.name} instructions`}
          />
        </CodeBlockActions>
        <CodeBlockContent wrap className="max-h-80 text-xs">
          {agent.instructions}
        </CodeBlockContent>
      </CodeBlock>
    </ListRow>
  );
}

/** Where delegated work goes: the built-in sub-agent and the coding agents on this machine, in the owner's order. */
function DelegationOrder() {
  const [state, setState] = useState<DelegationState>();
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState<number>();
  useEffect(() => {
    let current = true;
    void fetch("/api/delegation")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: DelegationState | undefined) => {
        if (current && body !== undefined) setState(body);
      })
      .catch(() => setError("Core did not answer."));
    return () => {
      current = false;
    };
  }, []);
  const save = async (order: DelegationState["order"]) => {
    setError(undefined);
    const response = await fetch("/api/delegation", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ order }),
    }).catch(() => undefined);
    if (response?.ok) setState((await response.json()) as DelegationState);
    else setError("The order was not saved.");
  };
  if (state === undefined) return null;
  const place = (from: number, to: number) => {
    const order = [...state.order];
    const [item] = order.splice(from, 1);
    if (item === undefined || to < 0 || to >= state.order.length) return;
    order.splice(to, 0, item);
    void save(order);
  };
  const move = (index: number, by: -1 | 1) => place(index, index + by);
  const label = (backend: string) =>
    state.backends.find((b) => b.backend === backend)?.label ?? backend;
  return (
    <Section
      title="Delegation"
      count={state.order.length}
      countLabel="backends"
    >
      <p className="px-2 pb-1 text-xs text-muted-foreground">
        Delegated work goes to the first one that is on and has tokens left.
        Drag to reorder.
      </p>
      {error === undefined ? null : (
        <span role="alert" className="px-2 text-xs text-destructive">
          {error}
        </span>
      )}
      {state.order.map((item, index) => {
        const info = state.backends.find((b) => b.backend === item.backend);
        const out = info?.exhaustedUntil !== undefined;
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the grip beside has keyboard moves
          <div
            key={item.backend}
            draggable
            onDragStart={() => setDragging(index)}
            onDragEnd={() => setDragging(undefined)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (dragging !== undefined && dragging !== index)
                place(dragging, index);
              setDragging(undefined);
            }}
            className={dragging === index ? "opacity-50" : undefined}
          >
            <ListRow
              icon={<GripVerticalIcon aria-hidden className="cursor-grab" />}
              title={label(item.backend)}
              muted={!item.enabled}
              status={
                <>
                  {info?.found === false ? (
                    <Badge variant="secondary">Not installed</Badge>
                  ) : null}
                  {out ? (
                    <Hint
                      label={info?.reason}
                      render={<Badge variant="destructive" />}
                    >
                      Out of tokens
                    </Hint>
                  ) : null}
                </>
              }
              actions={
                <>
                  <IconButton
                    label={`Move ${label(item.backend)} up`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUpIcon />
                  </IconButton>
                  <IconButton
                    label={`Move ${label(item.backend)} down`}
                    disabled={index === state.order.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDownIcon />
                  </IconButton>
                </>
              }
              switchProps={{
                checked: item.enabled,
                onChange: (checked) =>
                  void save(
                    state.order.map((entry, at) =>
                      at === index ? { ...entry, enabled: checked } : entry,
                    ),
                  ),
                label: `Use ${label(item.backend)}`,
              }}
            />
          </div>
        );
      })}
    </Section>
  );
}
