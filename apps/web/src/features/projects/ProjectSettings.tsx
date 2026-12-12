// A project's settings, as a page of Preferences under Projects: its name, icon and folders (through the project dialog), the model and thinking
// level its new conversations start with, its context and review choices, its check command and instructions, and
// its tool and skill switches. Each choice either follows the machine's ("Machine (…)") or is set for the project,
// with a reset.
import type {
  ProviderState,
  UpdateProject,
  Workspace,
} from "@workstation/protocol";
import { FolderIcon, FolderPlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { ScopeChip } from "@/components/ScopeChip.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { FolderPicker } from "@/features/conversations/FolderPicker.tsx";
import { IconPicker } from "@/features/conversations/ProjectDialog.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { pickerChoices } from "@/features/models/ModelPicker.tsx";
import { THINKING_LABELS } from "@/features/models/thinking.ts";
import {
  NARROW,
  SettingSelect,
  SettingsRow,
} from "@/features/preferences/layout.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { closeProjectSettings } from "@/features/projects/open.ts";
import { ThresholdRows } from "@/features/setup/ThresholdRows.tsx";
import { ProjectCoordinator } from "./ProjectCoordinator.tsx";
import { ProjectToolsSkills } from "./ProjectToolsSkills.tsx";

const MACHINE = "machine";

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
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [error, setError] = useState<string>();
  const preferences = usePreferences();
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
  const machineReview = preferences.value("hooks.review") === true;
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
        <h1
          className="min-w-0 truncate text-sm font-medium"
          title={project.folders.join("\n")}
        >
          {project.name}
        </h1>
        <ScopeChip scope="project" className="ml-auto" />
        <ControlButton
          label="Delete project"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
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
        </ControlButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className={`${NARROW} flex flex-col gap-6`}>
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
            <ul className="grid gap-1">
              {project.folders.map((folder, index) => (
                <li
                  key={folder}
                  className="flex items-center gap-2 rounded-lg bg-muted/50 py-1 pr-1 pl-2.5"
                >
                  <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-xs"
                    title={folder}
                  >
                    {folder}
                  </span>
                  {index === 0 && project.folders.length > 1 ? (
                    <span className="text-xs text-muted-foreground">Main</span>
                  ) : null}
                  <ControlButton
                    label={`Remove ${folder}`}
                    size="icon-xs"
                    disabled={project.folders.length < 2}
                    onClick={() =>
                      patch({
                        folders: project.folders.filter(
                          (item) => item !== folder,
                        ),
                      })
                    }
                  >
                    <XIcon />
                  </ControlButton>
                </li>
              ))}
            </ul>
            <div>
              <ControlButton
                label="Add folder"
                onClick={() => setPicking(true)}
              >
                <FolderPlusIcon />
              </ControlButton>
            </div>
          </Group>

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

          <Group title="Hooks">
            <SettingsRow label="Review answers once">
              <Choice
                label="Review answers once"
                value={
                  project.review === undefined
                    ? undefined
                    : String(project.review)
                }
                machine={machineReview ? "On" : "Off"}
                options={[
                  { value: "true", label: "On" },
                  { value: "false", label: "Off" },
                ]}
                onChange={(value) =>
                  patch({
                    review: value === null ? null : value === "true",
                  })
                }
              />
            </SettingsRow>
            <TextSetting
              label="Check after edits"
              placeholder="pnpm test"
              value={project.checkCommand ?? ""}
              mono
              onSave={(checkCommand) => patch({ checkCommand })}
            />
          </Group>

          <Group title="Instructions">
            <TextSetting
              label="For every conversation in this project"
              value={project.instructions ?? ""}
              multiline
              onSave={(instructions) => patch({ instructions })}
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
      </div>
      <FolderPicker
        open={picking}
        start={project.folders.at(-1)}
        onClose={() => setPicking(false)}
        onChoose={(paths) => {
          setPicking(false);
          const added = paths.filter((path) => !project.folders.includes(path));
          if (added.length > 0)
            patch({ folders: [...project.folders, ...added] });
        }}
      />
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
  value,
  placeholder,
  multiline = false,
  mono = false,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  mono?: boolean;
  onSave: (value: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    if (draft !== value) onSave(draft);
  };
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <Textarea
          id={id}
          value={draft}
          rows={5}
          onChange={(event) => setDraft(event.target.value)}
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
