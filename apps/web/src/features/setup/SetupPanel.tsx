// The right sidebar's setup of the conversation in the main area, in folding one-line sections: its folder, how full
// its context is and where it goes, its tools by group, its skills, the instructions it gets, and hooks when one is
// on. A new conversation not sent yet shows the tools and skills it will start with, and switching them there changes
// its project's (or, outside projects, every new conversation's). The design note is
// docs/discovery/advanced-controls-skills-workflows.md, section 2.
import type {
  ConversationSetup,
  FolderFile,
  InstructionLayer,
  Project,
  SetTools,
  SkillCatalog,
  ToolCatalog,
  ToolState,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { cn } from "cn";
import {
  ChevronRightIcon,
  RotateCcwIcon,
  SettingsIcon,
  Undo2Icon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import { ControlButton } from "@/components/ControlButton.tsx";
import { type Scope, ScopeChip } from "@/components/ScopeChip.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { showPanelTab } from "@/features/panel/WorkPanel.tsx";
import { openProjectSettings } from "@/features/projects/open.ts";
import { call } from "@/lib/api.ts";
import { ContextSection } from "./ContextSection.tsx";
import { FinalPromptButton } from "./FinalPrompt.tsx";
import { SetupSection } from "./SetupSection.tsx";
import { SkillsSection } from "./SkillsSection.tsx";
import { toolGroupIcon } from "./tool-icons.ts";

/** What the main area shows: a conversation, or a new one in a project (or none) that is not sent yet. */
export type SetupTarget =
  | { kind: "conversation"; id: number; busy: boolean }
  | { kind: "draft"; project: Project | undefined };

type Group = ConversationSetup["groups"][number];

const money = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

export function SetupPanel({
  target,
  workspace,
  usage,
  embedded = false,
}: {
  target: SetupTarget;
  workspace: Workspace | undefined;
  /** Inside the project settings: only the tool and skill switches. */
  embedded?: boolean;
  /** What the conversation has spent, for the header. */
  usage?: UsageSummary | undefined;
}) {
  const shell = useShell();
  const [setup, setSetup] = useState<ConversationSetup>();
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [skillCatalog, setSkillCatalog] = useState<SkillCatalog>();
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
    } else read<ConversationSetup>(`/api/conversations/${id}/setup`, setSetup);
    return () => {
      current = false;
    };
  }, [id, draftProject?.id, workspace, busy, reads]);

  /** Sends a change of switches to the conversation, or, for a new one, to its project or the defaults. */
  const send = useCallback(
    async (
      kind: "tools" | "skills",
      change: Record<string, boolean | null>,
    ) => {
      setError(undefined);
      const what = kind === "tools" ? "tools" : "skills";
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
          ? `/api/${kind}`
          : `/api/projects/${draftProject.id}/${kind}`,
        { [kind]: change },
      );
      if (failed !== undefined) setError(failed);
      else if (kind === "skills") reload();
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

  const groups =
    setup?.groups ??
    (catalog === undefined ? undefined : draftGroups(catalog, draftProject));
  // What this level sets itself, for the reset: a conversation's own switches, or a project's for a new one there.
  const ownLevel = draftProject === undefined ? "conversation" : "project";
  const ownSwitches = (groups ?? [])
    .flatMap((group) => group.tools)
    .filter((tool) => tool.source === ownLevel)
    .map((tool) => tool.name);
  const tools = groups?.flatMap((group) => group.tools) ?? [];
  const toolsOn = tools.filter(
    (tool) => tool.enabled && tool.unavailable === undefined,
  ).length;
  const skills = setup?.skills ?? skillCatalog?.skills;
  const stored = workspace?.conversations.find((item) => item.id === id);
  const section = workspace?.sections.find(
    (item) => item.id === stored?.sectionId,
  );
  const project =
    draftProject ??
    workspace?.projects.find((item) => item.id === section?.projectId);
  const folder = setup?.folder ?? project?.folders[0];

  return (
    <div className="flex flex-col gap-3 px-3 pt-3 pb-6 text-sm">
      {embedded ? null : (
        <StatusHeader
          scope={
            target.kind !== "draft"
              ? "conversation"
              : target.project === undefined
                ? "machine"
                : "project"
          }
          model={stored?.model.modelId}
          thinking={
            stored === undefined || stored.thinkingLevels.length <= 1
              ? undefined
              : stored.thinkingLevel
          }
          folder={folder}
          project={project}
          context={setup?.context}
          cost={usage?.total.cost}
        />
      )}

      {setup === undefined || id === undefined ? null : (
        <ContextSection
          setup={setup}
          view="settings"
          onBreakdown={() => {
            showPanelTab("context");
            shell.togglePanel(true);
          }}
          autoCompaction={stored?.autoCompaction}
          onAutoCompaction={(value) => {
            setError(undefined);
            void call("PUT", `/api/conversations/${id}/run`, {
              autoCompaction: value,
            }).then((failed) =>
              failed === undefined ? reload() : setError(failed),
            );
          }}
          compaction={stored?.compaction}
          onCompaction={(change) => {
            setError(undefined);
            void call("PUT", `/api/conversations/${id}/run`, {
              compaction: change,
            }).then((failed) =>
              failed === undefined ? reload() : setError(failed),
            );
          }}
        />
      )}

      <SetupSection
        id="tools"
        title="Tools"
        summary={`${toolsOn} of ${tools.length} on`}
        preferences="tools"
        actions={
          ownSwitches.length === 0 ? null : (
            <ControlButton
              label={
                draftProject === undefined
                  ? "Use the project's tools"
                  : "Use the machine's tools"
              }
              side="left"
              onClick={() =>
                void change(
                  Object.fromEntries(ownSwitches.map((name) => [name, null])),
                )
              }
            >
              <RotateCcwIcon />
            </ControlButton>
          )
        }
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

      {error === undefined ? null : (
        <p className="px-1 text-xs text-destructive">{error}</p>
      )}

      {setup === undefined ? null : (
        <Instructions
          {...(id === undefined ? {} : { id })}
          layers={setup.layers}
          folderFiles={setup.folderFiles ?? []}
          coordinatorName={workspace?.profile.name}
          onSaved={reload}
        />
      )}

      {project?.checkCommand === undefined || embedded ? null : (
        <SetupSection
          id="hooks"
          title="Hooks"
          summary="1 on"
          defaultOpen={false}
        >
          <p className="px-1 text-xs">Check after edits</p>
          <p className="truncate px-1 font-mono text-xs text-muted-foreground">
            {project.checkCommand}
          </p>
        </SetupSection>
      )}
    </div>
  );
}

/** The sidebar's first lines: what the conversation runs with and how far it has got, at a glance. */
function StatusHeader({
  scope,
  model,
  thinking,
  folder,
  project,
  context,
  cost,
}: {
  /** What the switches below change: this conversation, or a draft's project or machine defaults. */
  scope: Scope;
  model: string | undefined;
  thinking: string | undefined;
  folder: string | undefined;
  project: Project | undefined;
  context: ConversationSetup["context"] | undefined;
  cost: number | undefined;
}) {
  const percent =
    context?.used === undefined || context.limit === undefined
      ? undefined
      : Math.round((context.used / context.limit) * 100);
  const facts = [
    folder === undefined ? "No folder" : basename(folder),
    percent === undefined ? undefined : `${percent}% context`,
    cost === undefined || cost === 0 ? undefined : money.format(cost),
  ].filter((fact): fact is string => fact !== undefined);
  return (
    <header className="flex flex-col gap-0.5 px-1 pb-1">
      <div className="flex h-7 items-center gap-2">
        <ScopeChip scope={scope} />
        <span className="flex-1" />
        {project === undefined ? null : (
          <ControlButton
            label={`${project.name} settings`}
            side="left"
            onClick={() => openProjectSettings(project.id)}
          >
            <SettingsIcon />
          </ControlButton>
        )}
      </div>
      {model === undefined ? null : (
        <p className="truncate text-sm font-medium" title={model}>
          {model}
          {thinking === undefined ? null : (
            <span className="font-normal text-muted-foreground">
              {" "}
              · thinking {thinking}
            </span>
          )}
        </p>
      )}
      <p
        className="truncate text-xs text-foreground/75"
        title={folder ?? "Outside every project: no folder for tools."}
      >
        {project === undefined ? null : <span>{project.name} · </span>}
        {facts.join(" · ")}
      </p>
    </header>
  );
}

/** The last part of a path. */
function basename(path: string): string {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

/** A new conversation's tools: each tool's own default, then the defaults' switches, then its project's. */
function draftGroups(
  catalog: ToolCatalog,
  project: Project | undefined,
): Group[] {
  return catalog.groups.map((group) => ({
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
    <Collapsible className="rounded-md has-data-[panel-open]:bg-muted/30">
      <div
        className={cn(
          "flex h-8 items-center gap-2 rounded-md px-1 hover:bg-muted/40",
          unavailable && "text-muted-foreground",
        )}
        title={unavailable ? reason : group.description}
      >
        <CollapsibleTrigger
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-label={`${group.name} tools`}
        >
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
          <Icon className="size-4 shrink-0 text-foreground/70" />
          <span className="min-w-0 flex-1 truncate font-medium">
            {group.name}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {on}/{group.tools.length}
          </span>
        </CollapsibleTrigger>
        <Switch
          size="sm"
          aria-label={`All ${group.name} tools`}
          checked={on === group.tools.length}
          onCheckedChange={(checked) => set(group.tools, checked)}
        />
      </div>
      <CollapsibleContent>
        <ul className="flex flex-col pb-1 pl-[2.375rem]">
          {group.tools.map((tool) => (
            <li
              key={tool.name}
              className={cn(
                "flex h-7 items-center gap-2 pr-1",
                tool.unavailable !== undefined && "text-muted-foreground",
              )}
              title={
                tool.unavailable === undefined
                  ? tool.description
                  : `${tool.description}\n\n${tool.unavailable}`
              }
            >
              <span className="min-w-0 flex-1 truncate">{tool.label}</span>
              <Switch
                size="sm"
                aria-label={tool.label}
                checked={tool.enabled}
                onCheckedChange={(checked) => set([tool], checked)}
              />
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

const LEVELS: Record<InstructionLayer["level"], string> = {
  workstation: "Workstation",
  everyone: "All conversations",
  coordinator: "Coordinator",
  project: "Project",
  section: "Section",
  conversation: "This conversation",
};

/** Where to save a layer's instructions. */
function saveTarget(layer: InstructionLayer): [string, string] | undefined {
  switch (layer.level) {
    case "workstation":
      return undefined;
    case "everyone":
      return ["PUT", "/api/instructions"];
    case "coordinator":
      return ["PATCH", "/api/coordinator"];
    case "project":
      return ["PATCH", `/api/projects/${layer.id}`];
    case "section":
      return ["PATCH", `/api/sections/${layer.id}`];
    case "conversation":
      return ["PATCH", `/api/conversations/${layer.id}`];
  }
}

/** The instructions the agent gets, part by part, broadest first: each opens to read in full, and all but Workstation's own are edited in place. */
function Instructions({
  id,
  layers,
  folderFiles,
  coordinatorName,
  onSaved,
}: {
  /** The conversation, for its Final prompt. */
  id?: number;
  layers: InstructionLayer[];
  folderFiles: readonly FolderFile[];
  coordinatorName: string | undefined;
  onSaved: () => void;
}) {
  const active =
    layers.filter(
      (layer) => layer.level !== "workstation" && layer.text.trim() !== "",
    ).length + folderFiles.length;
  return (
    <SetupSection
      id="instructions"
      title="Instructions"
      summary={active === 0 ? "None set" : `${active} set`}
      defaultOpen={false}
      preferences="instructions"
      actions={id === undefined ? null : <FinalPromptButton id={id} />}
    >
      {layers.map((layer) => (
        <InstructionRow
          key={`${layer.level}:${layer.id ?? ""}`}
          layer={layer}
          label={
            layer.level === "coordinator"
              ? (coordinatorName ?? LEVELS.coordinator)
              : (layer.name ?? LEVELS[layer.level])
          }
          onSaved={onSaved}
        />
      ))}
      {folderFiles.map((file) => (
        <FolderFileRow key={file.path} file={file} />
      ))}
    </SetupSection>
  );
}

/** An `AGENTS.md` or `CLAUDE.md` from the folder up: read fresh for every request, changed in the file itself. */
function FolderFileRow({ file }: { file: FolderFile }) {
  const name = file.path.split("/").at(-1) ?? file.path;
  return (
    <Collapsible className="rounded-md hover:bg-muted/40 has-data-[panel-open]:bg-muted/40">
      <CollapsibleTrigger
        className="group/trigger flex w-full min-w-0 items-start gap-1.5 px-1 py-1.5 text-left"
        title={file.path}
      >
        <ChevronRightIcon className="mt-px size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-xs">
            <span className="truncate font-medium">{name}</span>
            <span className="text-muted-foreground">folder file</span>
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {file.path}
          </span>
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className="max-h-80 overflow-y-auto pr-1 pb-2 pl-6 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
          {file.text}
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}

function InstructionRow({
  layer,
  label,
  onSaved,
}: {
  layer: InstructionLayer;
  label: string;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState(layer.text);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  // A save elsewhere, or a new conversation: start from what is stored.
  useEffect(() => setDraft(layer.text), [layer.text]);
  const target = saveTarget(layer);
  const empty = layer.text.trim() === "";
  const changed = draft !== layer.text;
  const save = async () => {
    if (target === undefined || !changed) return;
    setSaving(true);
    setError(undefined);
    const failed = await call(target[0], target[1], { instructions: draft });
    setSaving(false);
    if (failed !== undefined) return setError(failed);
    onSaved();
  };
  const kind =
    layer.level === "project" || layer.level === "section"
      ? LEVELS[layer.level].toLowerCase()
      : undefined;
  return (
    <Collapsible className="rounded-md hover:bg-muted/40 has-data-[panel-open]:bg-muted/40">
      <CollapsibleTrigger className="group/trigger flex w-full min-w-0 items-start gap-1.5 px-1 py-1.5 text-left">
        <ChevronRightIcon className="mt-px size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-xs">
            <span className="truncate font-medium">{label}</span>
            {kind === undefined ? null : (
              <span className="text-muted-foreground">{kind}</span>
            )}
            {changed ? (
              <span
                className="size-1.5 shrink-0 rounded-full bg-primary"
                title="Not saved"
              />
            ) : null}
          </span>
          <span
            className={cn(
              "block truncate text-xs text-muted-foreground group-data-[panel-open]/trigger:hidden",
              empty && "opacity-60",
            )}
          >
            {empty ? "None" : layer.text}
          </span>
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-1.5 pr-1 pb-2 pl-6">
          {target === undefined ? (
            <p className="max-h-80 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
              {layer.text}
            </p>
          ) : (
            <form
              className="flex flex-col gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <Textarea
                value={draft}
                placeholder="None"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setDraft(layer.text);
                  if (
                    event.key === "Enter" &&
                    (event.metaKey || event.ctrlKey)
                  ) {
                    event.preventDefault();
                    void save();
                  }
                }}
                className="max-h-80 min-h-16 bg-background text-xs leading-relaxed md:text-xs dark:bg-background/40"
                aria-label={`${label} instructions`}
              />
              {error === undefined ? null : (
                <p className="text-xs text-destructive">{error}</p>
              )}
              {changed ? (
                <div className="flex justify-end gap-1">
                  <ControlButton
                    label="Revert changes"
                    type="button"
                    onClick={() => setDraft(layer.text)}
                  >
                    <Undo2Icon />
                  </ControlButton>
                  <Button type="submit" size="xs" disabled={saving}>
                    Save
                  </Button>
                </div>
              ) : null}
            </form>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
