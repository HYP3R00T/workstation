// A project's settings, as a page of Preferences under Projects: its name, icon and folders (each with Open in terminal
// and editor), the model and thinking level its new conversations
// start with, its context choices, workers, its own secrets, commands and instructions, and its tool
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
  ErrorLine,
  Hint,
  IconButton,
  Section,
  Switch,
} from "@workstation/ui";
import { FolderIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { OpenIn } from "@/components/OpenIn.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { SCOPES } from "@/components/scopes.tsx";
import { SettingsRow } from "@/components/settings/layout.tsx";
import { SecretsList } from "@/components/settings/SecretsList.tsx";
import { startChoices } from "@/features/agents/start-choices.ts";
import { IconPicker } from "@/features/conversations/ProjectDialog.tsx";
import { pickerChoices } from "@/features/models/ModelPicker.tsx";
import { THINKING_LABELS } from "@/features/models/thinking.ts";
import { PromptView } from "@/features/setup/PromptView.tsx";
import { ThresholdRows } from "@/features/setup/ThresholdRows.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { modelOn, useOnClaudeCode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { closeProjectSettings } from "@/state/project-settings.ts";
import { workspaceApi } from "@/state/workspace.ts";
import { ProjectComputer } from "./ProjectComputer.tsx";
import { ProjectCoordinator } from "./ProjectCoordinator.tsx";
import { ProjectHow } from "./ProjectHow.tsx";
import { ProjectNetwork } from "./ProjectNetwork.tsx";
import { ProjectToolsSkills } from "./ProjectToolsSkills.tsx";
import { Choice, Group, NameField, TextSetting } from "./project-fields.tsx";
import { SavedCommands } from "./SavedCommands.tsx";

/** Levels Claude Code does not have: its least is low. */
const LESS_THAN_CLAUDE_CODE = ["off", "minimal"];

export function ProjectSettings({
  projectId,
  workspace,
  providers,
}: {
  projectId: string | undefined;
  workspace: Workspace | undefined;
  providers: ProviderState | undefined;
}) {
  const project = workspace?.projects.find((item) => item.id === projectId);
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [error, setError] = useState<string>();
  // Words typed but not saved yet, which the coordinator's prompt on the right shows as they are typed.
  const [leadDraft, setLeadDraft] = useState<{
    projectInstructions?: string;
    lead?: string;
  }>({});
  const preferences = usePreferences();
  const onClaudeCode = useOnClaudeCode();
  // The agents a conversation can start as, and the machine's choice, for "Start as".
  const agentDefs = useFetched<AgentDefCatalog>("/api/agent-defs").value;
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
  // What the project names as Core reads it now: on Claude Code, the same model had from there, else the machine's.
  const ownModel =
    project?.model === undefined
      ? ""
      : `${project.model.provider}/${project.model.modelId}`;
  const model =
    modelOn(ownModel, onClaudeCode) ||
    models
      .map((choice) => `${choice.provider}/${choice.modelId}`)
      .find(
        (ref) =>
          onClaudeCode && ref === `claude-code/${project?.model?.modelId}`,
      );
  const thinking = Object.entries(THINKING_LABELS).filter(
    ([level]) => !onClaudeCode || !LESS_THAN_CLAUDE_CODE.includes(level),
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
          label="This project's conversations; over the machine's defaults"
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
                  agentsChange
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

            <ProjectHow
              project={project}
              workspace={workspace}
              providers={providers}
            />

            <Group title="New conversations">
              <SettingsRow label="Model">
                <Choice
                  label="Model"
                  value={model}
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
                  value={
                    onClaudeCode &&
                    LESS_THAN_CLAUDE_CODE.includes(project.thinkingLevel ?? "")
                      ? "low"
                      : project.thinkingLevel
                  }
                  machine={THINKING_LABELS[providers?.thinkingLevel ?? "off"]}
                  options={thinking.map(([value, label]) => ({ value, label }))}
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
              {onClaudeCode ? null : (
                <ThresholdRows
                  page
                  compaction={project.compaction}
                  onChange={(change) => patch({ compaction: change })}
                />
              )}
            </Group>

            <Group title="Safety">
              <SettingsRow
                label="Run in a sandbox"
                htmlFor={`${project.id}-sandbox`}
                info="What agents run in this project's folders can change only those folders, a scratch folder and tool caches of its own. Your other folders are not there, but settings and sign-ins in hidden folders can be read. From the next command on."
              >
                <Switch
                  id={`${project.id}-sandbox`}
                  checked={project.sandbox === true}
                  onCheckedChange={(sandbox) => patch({ sandbox })}
                />
              </SettingsRow>
              {project.sandbox === true ? (
                <ProjectNetwork
                  projectId={project.id}
                  network={project.network}
                  onChange={patch}
                />
              ) : null}
              <ProjectComputer project={project} onChange={patch} />
            </Group>

            <Group title="Workers">
              <SettingsRow
                label="Review changes"
                htmlFor={`${project.id}-review`}
                info="The Lead has a second worker review each change before it reports it done."
              >
                <Switch
                  id={`${project.id}-review`}
                  checked={project.review === true}
                  onCheckedChange={(review) => patch({ review })}
                />
              </SettingsRow>
              {onClaudeCode ? null : (
                <>
                  <SettingsRow
                    label="Dev worktree"
                    htmlFor={`${project.id}-isolation`}
                    info="Workers change code in one dev worktree beside the project's folder, on the branch dev, taking turns; the folder you work in is not changed. If you have dev checked out there, each works in a copy and finished work is merged into it. Outside git, workers take turns in the folder."
                  >
                    <Switch
                      id={`${project.id}-isolation`}
                      checked={project.isolation === true}
                      onCheckedChange={(isolation) => patch({ isolation })}
                    />
                  </SettingsRow>
                  {project.isolation === true ? (
                    <SettingsRow
                      label="Several at once"
                      htmlFor={`${project.id}-parallel`}
                      info="Instead of waiting for the dev worktree, a worker gets one of its own. Its commits are merged into dev when it is done, and conflicts are reported."
                    >
                      <Switch
                        id={`${project.id}-parallel`}
                        checked={project.parallel === true}
                        onCheckedChange={(parallel) => patch({ parallel })}
                      />
                    </SettingsRow>
                  ) : null}
                </>
              )}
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
                place={`project.instructions:${project.id}`}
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
                place={`project.lead:${project.id}`}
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

            <ErrorLine className="text-sm">{error}</ErrorLine>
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
