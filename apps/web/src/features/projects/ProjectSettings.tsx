// A project's settings, as a page of Preferences under Projects: its name, icon and folders (through the project dialog), the model and thinking
// level its new conversations start with, its context and review choices, its check command and instructions, and
// its tool and skill switches. Each choice either follows the machine's ("Machine (…)") or is set for the project,
// with a reset.
import type {
  ProviderState,
  UpdateProject,
  Workspace,
} from "@workstation/protocol";
import { PencilIcon, RotateCcwIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { ScopeChip } from "@/components/ScopeChip.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ProjectDialog } from "@/features/conversations/ProjectDialog.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { pickerChoices } from "@/features/models/ModelPicker.tsx";
import { THINKING_LABELS } from "@/features/models/thinking.ts";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { SetupPanel } from "@/features/setup/SetupPanel.tsx";
import { ThresholdRows } from "@/features/setup/ThresholdRows.tsx";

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
  const [editing, setEditing] = useState(false);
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
  if (project === undefined) return null;
  return (
    <section
      aria-label={`${project.name} settings`}
      className="flex h-full min-h-0 flex-col"
    >
      <>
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
          <ControlButton
            label="Name, icon and folders"
            onClick={() => setEditing(true)}
          >
            <PencilIcon />
          </ControlButton>
          <ScopeChip scope="project" className="ml-auto" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-4">
          <Group title="New conversations">
            <Row
              label="Model"
              own={project.model !== undefined}
              onReset={() => patch({ model: null })}
            >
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
            </Row>
            <Row
              label="Thinking"
              own={project.thinkingLevel !== undefined}
              onReset={() => patch({ thinkingLevel: null })}
            >
              <Choice
                label="Thinking"
                value={project.thinkingLevel}
                machine={THINKING_LABELS[providers?.thinkingLevel ?? "off"]}
                options={Object.entries(THINKING_LABELS).map(
                  ([value, label]) => ({ value, label }),
                )}
                onChange={(value) => patch({ thinkingLevel: value })}
              />
            </Row>
          </Group>

          <Group title="Context">
            <Row
              label="Summarize when full"
              own={project.autoCompaction !== undefined}
              onReset={() => patch({ autoCompaction: null })}
            >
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
            </Row>
            <div className="-mx-1">
              <ThresholdRows
                compaction={project.compaction}
                onChange={(change) => patch({ compaction: change })}
              />
            </div>
          </Group>

          <Group title="Hooks">
            <Row
              label="Review answers once"
              own={project.review !== undefined}
              onReset={() => patch({ review: null })}
            >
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
            </Row>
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

          <Group title="Tools and skills">
            <div className="-mx-3">
              <SetupPanel
                target={{ kind: "draft", project }}
                workspace={workspace}
                embedded
              />
            </div>
          </Group>

          {error === undefined ? null : (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <ProjectDialog
          open={editing}
          project={project}
          onClose={() => setEditing(false)}
        />
      </>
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

/**
 * One setting: its name, its control and a reset to the machine's. The control's "Machine (…)" choice shows that it
 * follows the machine; the reset shows only when the project sets its own.
 */
function Row({
  label,
  own,
  onReset,
  children,
}: {
  label: string;
  own: boolean;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-9 items-center gap-3">
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      {children}
      <ControlButton
        label="Back to the machine's"
        side="left"
        disabled={!own}
        className={own ? "" : "invisible"}
        onClick={onReset}
      >
        <RotateCcwIcon />
      </ControlButton>
    </div>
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
  const items = [
    { value: MACHINE, label: `Machine (${machine ?? "default"})` },
    ...options,
  ];
  return (
    <Select
      items={items}
      value={value ?? MACHINE}
      onValueChange={(next) => {
        if (next === null) return;
        onChange(next === MACHINE ? null : next);
      }}
    >
      <SelectTrigger size="sm" aria-label={label} className="w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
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
