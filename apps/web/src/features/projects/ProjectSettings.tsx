// A project's settings, as a page of Preferences under Projects: its name, icon and folders (each with Open in terminal
// and editor), its repository's open pull requests and issues, the model and thinking level its new conversations
// start with, its context choices, workers, sandbox (coming), its own secrets, commands and instructions, and its tool
// and skill switches. Each choice either follows the machine's ("Machine (…)") or is set for the project,
// with a reset. On the right, the whole prompt the project's Lead receives, which follows the instructions as typed.
import type {
  AgentDefCatalog,
  ProviderState,
  UpdateProject,
  Workspace,
} from "@workstation/protocol";
import {
  Badge,
  ComingSoonRow,
  Hint,
  IconButton,
  InfoTip,
  Input,
  Section,
  Switch,
  Textarea,
} from "@workstation/ui";
import { FolderIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { OpenIn } from "@/components/OpenIn.tsx";
import { SCOPES } from "@/components/scopes.tsx";
import { prefillComposer } from "@/features/chat/prefill.ts";
import { IconPicker } from "@/features/conversations/ProjectDialog.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { pickerChoices } from "@/features/models/ModelPicker.tsx";
import { THINKING_LABELS } from "@/features/models/thinking.ts";
import { SettingSelect, SettingsRow } from "@/features/preferences/layout.tsx";
import { SecretsList } from "@/features/preferences/SecretsPage.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { closeProjectSettings } from "@/features/projects/open.ts";
import { PromptView } from "@/features/setup/PromptView.tsx";
import { ThresholdRows } from "@/features/setup/ThresholdRows.tsx";
import { ProjectCoordinator } from "./ProjectCoordinator.tsx";
import { ProjectGitHub } from "./ProjectGitHub.tsx";
import { ProjectHow } from "./ProjectHow.tsx";
import { ProjectToolsSkills } from "./ProjectToolsSkills.tsx";
import { SavedCommands } from "./SavedCommands.tsx";

const MACHINE = "machine";

export function ProjectSettings({
  projectId,
  workspace,
  providers,
  onNew,
}: {
  projectId: string | undefined;
  workspace: Workspace | undefined;
  providers: ProviderState | undefined;
  /** Opens a new conversation in one of the project's sections. */
  onNew: (sectionId: string) => void;
}) {
  const project = workspace?.projects.find((item) => item.id === projectId);
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [error, setError] = useState<string>();
  // Words typed but not saved yet, which the Lead's prompt on the right shows as they are typed.
  const [leadDraft, setLeadDraft] = useState<{
    projectInstructions?: string;
    lead?: string;
  }>({});
  const preferences = usePreferences();
  // The agents a conversation can start as, and the machine's choice, for "Start as".
  const [agentDefs, setAgentDefs] = useState<AgentDefCatalog>();
  useEffect(() => {
    let current = true;
    void fetch("/api/agent-defs")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: AgentDefCatalog | undefined) => {
        if (current) setAgentDefs(body);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  const patch = (change: UpdateProject) => {
    if (project === undefined) return;
    setError(undefined);
    void workspaceApi.updateProject(project.id, change).then(setError);
  };
  const models =
    providers === undefined
      ? []
      : pickerChoices(
          providers,
          (preferences.value("models.enabled") as string[]) ?? [],
        );
  const machineModel = models.find(
    (choice) =>
      choice.provider === providers?.model.provider &&
      choice.modelId === providers?.model.modelId,
  );
  const machineSummarize = preferences.value("agent.autoCompaction") !== false;
  const conversations =
    workspace?.conversations.filter((item) =>
      workspace.sections.some(
        (section) =>
          section.projectId === project?.id && section.id === item.sectionId,
      ),
    ).length ?? 0;
  if (project === undefined) return null;
  return (
    <section
      aria-label={`${project.name} settings`}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4">
        <ProjectIcon
          icon={project.icon}
          color={project.color}
          className="size-4"
        />
        <h1 className="flex min-w-0 text-sm font-medium">
          <Hint label={project.folders.join("\n")}>
            <span className="truncate">{project.name}</span>
          </Hint>
        </h1>
        <Hint
          label={SCOPES.project.hint}
          render={<Badge variant="secondary" className="ml-auto" />}
        >
          <FolderIcon />
          {SCOPES.project.label}
        </Hint>
        <IconButton
          danger
          label="Delete project"
          onClick={() =>
            setConfirm({
              title: `Delete ${project.name}?`,
              description: `${conversations === 1 ? "Its conversation goes" : `Its ${conversations} conversations go`} too. Files stay.`,
              confirm: "Delete",
              run: async () => {
                const failed = await workspaceApi.deleteProject(project.id);
                if (failed === undefined) closeProjectSettings();
                return failed;
              },
            })
          }
        >
          <Trash2Icon />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="grid items-start gap-8 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-6">
            <Group title="Project">
              <div className="flex items-center gap-2 pb-1">
                <IconPicker
                  icon={project.icon}
                  color={project.color}
                  onChange={(change) => patch(change)}
                />
                <NameField
                  key={project.name}
                  value={project.name}
                  onSave={(name) => patch({ name })}
                />
              </div>
              <Section foldId="project-folders" title="Folders">
                <AppFolders
                  folders={project.folders.map((path, i) => ({
                    path,
                    ...(i === 0 && project.folders.length > 1
                      ? { badges: ["Main"] }
                      : {}),
                    actions: <OpenIn folder={path} />,
                  }))}
                  minimum={1}
                  onAdd={(paths) =>
                    patch({ folders: [...project.folders, ...paths] })
                  }
                  onRemove={(path) =>
                    patch({
                      folders: project.folders.filter((item) => item !== path),
                    })
                  }
                />
              </Section>
            </Group>

            <Group title="GitHub">
              <p className="text-xs text-muted-foreground">
                Open pull requests and issues of this project's repository, read
                with gh. Details open on GitHub.
              </p>
              <ProjectGitHub
                projectId={project.id}
                onAsk={(text) => {
                  const section = workspace?.sections.find(
                    (item) => item.projectId === project.id,
                  );
                  if (section === undefined) return;
                  prefillComposer(text);
                  onNew(section.id);
                }}
              />
            </Group>

            <ProjectHow
              project={project}
              workspace={workspace}
              providers={providers}
            />

            <Group title="New conversations">
              <SettingsRow label="Model">
                <Choice
                  label="Model"
                  value={
                    project.model === undefined
                      ? undefined
                      : `${project.model.provider}/${project.model.modelId}`
                  }
                  machine={machineModel?.name}
                  options={models.map((choice) => ({
                    value: `${choice.provider}/${choice.modelId}`,
                    label: choice.name,
                  }))}
                  onChange={(value) => {
                    const choice = models.find(
                      (item) => `${item.provider}/${item.modelId}` === value,
                    );
                    patch({
                      model:
                        choice === undefined
                          ? null
                          : {
                              provider: choice.provider,
                              modelId: choice.modelId,
                            },
                    });
                  }}
                />
              </SettingsRow>
              <SettingsRow
                label="Start as"
                info="The agent a new conversation here starts as. It is a starting point: type #name in a conversation to change it, or # alone to drop it."
              >
                <Choice
                  label="Start as"
                  value={project.startAs}
                  machine={agentDefs?.startAs ?? "No agent"}
                  options={[
                    { value: "none", label: "No agent" },
                    ...startChoices(agentDefs, project.startAs),
                  ]}
                  onChange={(value) => patch({ startAs: value })}
                />
              </SettingsRow>
              <SettingsRow label="Thinking">
                <Choice
                  label="Thinking"
                  value={project.thinkingLevel}
                  machine={THINKING_LABELS[providers?.thinkingLevel ?? "off"]}
                  options={Object.entries(THINKING_LABELS).map(
                    ([value, label]) => ({ value, label }),
                  )}
                  onChange={(value) => patch({ thinkingLevel: value })}
                />
              </SettingsRow>
            </Group>

            <Group title="Context">
              <SettingsRow label="Summarize when full">
                <Choice
                  label="Summarize when full"
                  value={
                    project.autoCompaction === undefined
                      ? undefined
                      : String(project.autoCompaction)
                  }
                  machine={machineSummarize ? "On" : "Off"}
                  options={[
                    { value: "true", label: "On" },
                    { value: "false", label: "Off" },
                  ]}
                  onChange={(value) =>
                    patch({
                      autoCompaction: value === null ? null : value === "true",
                    })
                  }
                />
              </SettingsRow>
              <ThresholdRows
                page
                compaction={project.compaction}
                onChange={(change) => patch({ compaction: change })}
              />
            </Group>

            <Group title="Workers">
              <SettingsRow
                label="Review changes"
                htmlFor={`${project.id}-review`}
                info="The coordinator has a second worker review each change before it reports it done."
              >
                <Switch
                  id={`${project.id}-review`}
                  checked={project.review === true}
                  onCheckedChange={(review) => patch({ review })}
                />
              </SettingsRow>
              <SettingsRow
                label="Dev worktree"
                htmlFor={`${project.id}-isolation`}
                info="Workers change code in one dev worktree beside the project's folder, on the branch athena/dev, taking turns; the folder you work in is never changed. Outside git, workers take turns in the folder."
              >
                <Switch
                  id={`${project.id}-isolation`}
                  checked={project.isolation === true}
                  onCheckedChange={(isolation) => patch({ isolation })}
                />
              </SettingsRow>
            </Group>

            <Group title="Sandbox">
              <ComingSoonRow
                label="Run commands in a sandbox"
                info="Commands could write only in this project's folders, enforced by the system."
                preview={<Switch aria-label="Run commands in a sandbox" />}
              />
            </Group>

            <Group title="Secrets">
              <p className="text-xs text-muted-foreground">
                Only for this project's conversations. A name that is also set
                on the machine uses this value here.
              </p>
              <SecretsList project={project.id} />
            </Group>

            <Group title="Commands">
              <SavedCommands
                commands={project.commands ?? []}
                onSave={(commands) => patch({ commands })}
              />
            </Group>

            <Group title="Instructions">
              <TextSetting
                label="For every conversation in this project"
                value={project.instructions ?? ""}
                multiline
                onDraft={(projectInstructions) =>
                  setLeadDraft((draft) => ({ ...draft, projectInstructions }))
                }
                onSave={(instructions) => {
                  setLeadDraft(
                    ({ projectInstructions: _gone, ...rest }) => rest,
                  );
                  patch({ instructions });
                }}
              />
              <TextSetting
                label="For the Lead only"
                info="lead.md beside the project's notes in the Workstation folder: how its Lead runs this project, read after its profile. The Lead can change it when you ask."
                value={project.lead ?? ""}
                multiline
                onDraft={(lead) =>
                  setLeadDraft((draft) => ({ ...draft, lead }))
                }
                onSave={(lead) => {
                  setLeadDraft(({ lead: _gone, ...rest }) => rest);
                  patch({ lead });
                }}
              />
            </Group>

            <ProjectToolsSkills project={project} />

            <ProjectCoordinator project={project} />

            {error === undefined ? null : (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <PromptView
            name="its Lead"
            target={{ lead: project.id }}
            draft={leadDraft}
            refresh={[project, workspace?.personalization]}
          />
        </div>
      </div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** A select whose first choice follows the machine's value. */
/** The agents a new conversation can start as: usable, switched on, and not ones that only run as a child. */
export function startChoices(
  catalog: AgentDefCatalog | undefined,
  current: string | undefined,
): { value: string; label: string }[] {
  const names = (catalog?.agents ?? [])
    .filter(
      (agent) =>
        agent.scope !== "builtin" &&
        agent.status === "ok" &&
        agent.enabled &&
        agent.mode !== "ask",
    )
    .map((agent) => agent.name);
  // A choice whose agent is gone stays in the list, so it can be seen and changed.
  if (current !== undefined && current !== "none" && !names.includes(current))
    names.push(current);
  return names.map((name) => ({ value: name, label: name }));
}

function Choice({
  label,
  value,
  machine,
  options,
  onChange,
}: {
  label: string;
  value: string | undefined;
  machine: string | undefined;
  options: { value: string; label: string }[];
  onChange: (value: string | null) => void;
}) {
  return (
    <SettingSelect
      label={label}
      value={value ?? MACHINE}
      items={[
        { value: MACHINE, label: `Machine (${machine ?? "default"})` },
        ...options,
      ]}
      onChange={(next) => onChange(next === MACHINE ? null : next)}
    />
  );
}

/** Text saved when the field loses focus, if it changed. Empty removes it. */
function TextSetting({
  label,
  info,
  value,
  placeholder,
  multiline = false,
  mono = false,
  onSave,
  onDraft,
}: {
  label: string;
  /** A line or two behind an info button beside the label. */
  info?: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  mono?: boolean;
  onSave: (value: string) => void;
  /** What is being typed, before it is saved. */
  onDraft?: (value: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    if (draft !== value) onSave(draft);
  };
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="inline-flex items-center gap-1">
        <label htmlFor={id}>{label}</label>
        {info === undefined ? null : (
          <InfoTip label={`About ${label}`}>{info}</InfoTip>
        )}
      </span>
      {multiline ? (
        <Textarea
          id={id}
          value={draft}
          rows={5}
          onChange={(event) => {
            setDraft(event.target.value);
            onDraft?.(event.target.value);
          }}
          onBlur={save}
        />
      ) : (
        <Input
          id={id}
          value={draft}
          {...(placeholder === undefined ? {} : { placeholder })}
          className={mono ? "font-mono text-xs" : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
          }}
        />
      )}
    </div>
  );
}

/** The project's name, saved when the field loses focus; an empty name goes back to the saved one. */
function NameField({
  value,
  onSave,
}: {
  value: string;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const save = () => {
    const next = draft.trim();
    if (next === "") setDraft(value);
    else if (next !== value) onSave(next);
  };
  return (
    <Input
      aria-label="Project name"
      value={draft}
      maxLength={80}
      className="h-9 flex-1 text-base font-medium"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}
