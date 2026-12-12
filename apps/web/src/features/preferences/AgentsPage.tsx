// Preferences › Agents: the named agents Core found (`.agents/agents`, and the read-only `.claude` and plugin folders
// Advanced can switch off) with a switch for each, for every new conversation. Typing `#name` makes a conversation one;
// skills and the `subagent` tool start one as a child. Files in `~/.agents/agents` can be written, copied into and
// removed here; the rest are read-only. Project switches live on the project's settings page. The design note is
// docs/discovery/agents-registry-and-modes.md.
import type {
  AgentDefCatalog,
  AgentState,
  DelegationState,
} from "@workstation/protocol";
import { cn } from "cn";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  CopyPlusIcon,
  FolderIcon,
  FolderXIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { AgentFace } from "@/features/agents/AgentFace.tsx";
import { call } from "@/lib/api.ts";

const SCOPES: Record<AgentState["scope"], string> = {
  project: "Project",
  user: "Yours",
  plugin: "Plugin",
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

const TEMPLATE = `---
name: new-agent
description: What it does and when to use it.
tools: Read, Grep, Glob
mode: be
tone: concise
avatar: Juno
---

You are ...
`;

export function AgentsPage() {
  const [catalog, setCatalog] = useState<AgentDefCatalog>();
  const [error, setError] = useState<string>();
  const [reads, setReads] = useState(0);
  const [draft, setDraft] = useState<{ name: string; text: string }>();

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

  const agents = catalog?.agents ?? [];
  const roots = (catalog?.roots ?? []).filter(
    (root) => root.exists || root.scope === "user",
  );
  const save = async () => {
    if (draft === undefined) return;
    if (await run("PUT", "/api/agent-defs", draft)) setDraft(undefined);
  };
  return (
    <div className="flex flex-col gap-6 py-2">
      {error === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {draft === undefined ? null : (
        <section aria-label="Edit agent" className="flex flex-col gap-2">
          <div className="flex h-8 items-center gap-2">
            <h2 className="flex-1 text-sm font-semibold">{draft.name}</h2>
            <ControlButton label="Discard" onClick={() => setDraft(undefined)}>
              <Undo2Icon />
            </ControlButton>
            <Button size="sm" onClick={() => void save()}>
              Save
            </Button>
          </div>
          <textarea
            aria-label="Agent file"
            className="min-h-64 w-full rounded-md bg-muted/40 p-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            spellCheck={false}
            value={draft.text}
            onChange={(event) =>
              setDraft({ ...draft, text: event.target.value })
            }
          />
        </section>
      )}
      <DelegationOrder />
      <section aria-label="Folders" className="flex flex-col gap-1">
        <div className="flex h-8 items-center gap-1">
          <h2 className="flex-1 text-sm font-semibold">Folders</h2>
          <ControlButton
            label="Look for agents again"
            onClick={() => void run("POST", "/api/agent-defs/refresh")}
          >
            <RefreshCwIcon />
          </ControlButton>
        </div>
        {roots.map((root) => (
          <div
            key={root.path}
            className={cn(
              "flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted/40",
              !root.exists && "text-muted-foreground",
            )}
          >
            {root.exists ? (
              <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <FolderXIcon className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="w-32 shrink-0 truncate text-sm">{root.label}</span>
            <span
              title={root.path}
              className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
            >
              {root.path}
            </span>
            <span className="w-8 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {root.exists ? root.count : "–"}
            </span>
          </div>
        ))}
      </section>
      <section aria-label="Agents" className="flex flex-col gap-1">
        <div className="flex h-8 items-center gap-2">
          <h2 className="text-sm font-semibold">Agents</h2>
          <span className="flex-1 text-xs text-muted-foreground tabular-nums">
            {agents.filter((agent) => agent.enabled).length} of{" "}
            {agents.filter((agent) => agent.status === "ok").length} on
          </span>
          <ControlButton
            label="New agent"
            onClick={() => setDraft({ name: "new-agent", text: TEMPLATE })}
          >
            <PlusIcon />
          </ControlButton>
        </div>
        {catalog !== undefined && agents.length === 0 ? (
          <p className="text-xs text-muted-foreground">No agents found.</p>
        ) : null}
        {agents.map((agent) => (
          <AgentRow
            key={agent.path}
            agent={agent}
            onEdit={() =>
              setDraft({ name: agent.name, text: agentText(agent) })
            }
            onCopy={() =>
              setDraft({ name: agent.name, text: agentText(agent) })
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
      </section>
    </div>
  );
}

function AgentRow({
  agent,
  onEdit,
  onCopy,
  onRemove,
  onToggle,
}: {
  agent: AgentState;
  onEdit: () => void;
  onCopy: () => void;
  onRemove: () => void;
  onToggle: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const usable = agent.status === "ok";
  const mine = agent.editable && agent.scope === "user";
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-md has-data-[panel-open]:bg-muted/30"
    >
      <div className="flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted/40">
        <CollapsibleTrigger
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-label={`${agent.name} details`}
          title={agent.description}
        >
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
          <AgentFace agent={agent} className="size-5" />
          <span
            className={cn(
              "truncate text-sm",
              !usable && "text-muted-foreground",
            )}
          >
            {agent.name}
          </span>
          <Badge variant="secondary">{agent.label}</Badge>
          <Badge variant="outline">{SCOPES[agent.scope]}</Badge>
          {agent.mode === "ask" ? (
            <Badge variant="outline" title="Always runs as a subagent">
              Ask
            </Badge>
          ) : null}
          {agent.role === "coordinator" ? (
            <Badge variant="outline">Coordinator</Badge>
          ) : null}
          {agent.status === "ok" ? null : (
            <Badge
              variant={agent.status === "problem" ? "destructive" : "outline"}
              title={
                agent.status === "problem"
                  ? agent.problem
                  : `Shadowed by ${agent.shadowedBy}`
              }
            >
              {agent.status === "problem" ? "Problem" : "Shadowed"}
            </Badge>
          )}
        </CollapsibleTrigger>
        {mine ? (
          <>
            <ControlButton label={`Edit ${agent.name}`} onClick={onEdit}>
              <PencilIcon />
            </ControlButton>
            <ControlButton label={`Delete ${agent.name}`} onClick={onRemove}>
              <Trash2Icon />
            </ControlButton>
          </>
        ) : (
          <ControlButton
            label={`Copy ${agent.name} to ~/.agents/agents`}
            onClick={onCopy}
          >
            <CopyPlusIcon />
          </ControlButton>
        )}
        <Switch
          size="sm"
          aria-label={`${agent.name} in new conversations`}
          disabled={!usable}
          checked={agent.enabled && usable}
          onCheckedChange={(checked) => onToggle(checked)}
        />
      </div>
      <CollapsibleContent className="flex flex-col gap-2 px-9 pb-3 text-xs">
        <p className="text-foreground/80">{agent.description}</p>
        <dl className="grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1 text-muted-foreground">
          <dt>File</dt>
          <dd className="truncate font-mono" title={agent.path}>
            {agent.path}
          </dd>
          <dt>Model</dt>
          <dd>{agent.model ?? "Inherited"}</dd>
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
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 font-mono">
          {agent.instructions}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Where delegated work goes: the built-in sub-agent and the coding agents on this machine, in the owner's order. */
function DelegationOrder() {
  const [state, setState] = useState<DelegationState>();
  const [error, setError] = useState<string>();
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
  const move = (index: number, by: -1 | 1) => {
    const order = [...state.order];
    const other = order[index + by];
    const item = order[index];
    if (other === undefined || item === undefined) return;
    order[index] = other;
    order[index + by] = item;
    void save(order);
  };
  return (
    <section aria-label="Delegation order" className="flex flex-col gap-1">
      <div className="flex h-8 items-center gap-2">
        <h2 className="text-sm font-semibold">Delegation order</h2>
        {error === undefined ? null : (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
      </div>
      {state.order.map((item, index) => {
        const info = state.backends.find((b) => b.backend === item.backend);
        const out = info?.exhaustedUntil !== undefined;
        return (
          <div
            key={item.backend}
            className={cn(
              "flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted/40",
              !item.enabled && "text-muted-foreground",
            )}
          >
            <span className="w-4 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm">
              {info?.label ?? item.backend}
            </span>
            {info?.found === false ? (
              <Badge variant="outline">Not installed</Badge>
            ) : null}
            {out ? (
              <Badge variant="destructive" title={info?.reason}>
                Out of tokens
              </Badge>
            ) : null}
            <ControlButton
              label={`Move ${info?.label ?? item.backend} up`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUpIcon />
            </ControlButton>
            <ControlButton
              label={`Move ${info?.label ?? item.backend} down`}
              disabled={index === state.order.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDownIcon />
            </ControlButton>
            <Switch
              size="sm"
              aria-label={`Use ${info?.label ?? item.backend}`}
              checked={item.enabled}
              onCheckedChange={(checked) =>
                void save(
                  state.order.map((entry, at) =>
                    at === index ? { ...entry, enabled: checked } : entry,
                  ),
                )
              }
            />
          </div>
        );
      })}
    </section>
  );
}
