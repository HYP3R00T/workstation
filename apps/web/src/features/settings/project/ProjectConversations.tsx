// A project's page › Conversations: what new ones here start with, their context, the workers, and the instructions and
// notes agents get. A choice follows the computer's ("Computer (…)") until the project has its own. On the right, the whole
// prompt the project's Lead receives, which follows the instructions as typed.
import type {
  AgentDefCatalog,
  Project,
  ProviderState,
  UpdateProject,
  Workspace,
} from "@workstation/protocol";
import { Section, SettingsGroup, Switch } from "@workstation/ui";
import { useState } from "react";
import { SettingsRow } from "@/components/settings/layout.tsx";
import { startChoices } from "@/features/agent/agents/start-choices.ts";
import { Notes, notesFor } from "@/features/agent/memory/Notes.tsx";
import { pickerChoices } from "@/features/agent/models/ModelPicker.tsx";
import {
  LESS_THAN_CLAUDE_CODE,
  THINKING_LABELS,
} from "@/features/agent/models/thinking.ts";
import { PromptView } from "@/features/conversation/context/PromptView.tsx";
import { ThresholdRows } from "@/features/conversation/context/ThresholdRows.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { modelOn, useOnClaudeCode } from "@/state/settings/mode.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { Choice, TextSetting } from "./project-fields.tsx";

/** The files every agent in a folder reads first. */
const GUIDES = ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".cursorrules"];

export function ProjectConversations({
  project,
  patch,
  workspace,
  providers,
}: {
  project: Project;
  patch: (change: UpdateProject) => void;
  workspace: Workspace | undefined;
  providers: ProviderState | undefined;
}) {
  // Words typed but not saved yet, which the coordinator's prompt on the right shows as they are typed.
  const [leadDraft, setLeadDraft] = useState<{
    projectInstructions?: string;
    lead?: string;
  }>({});
  const preferences = usePreferences();
  const onClaudeCode = useOnClaudeCode();
  // The agents a conversation can start as, and the computer's choice, for "Start as".
  const agentDefs = useFetched<AgentDefCatalog>("/api/agent-defs").value;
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
  // What the project names as Core reads it now: on Claude Code, the same model had from there, else the computer's.
  const ownModel =
    project.model === undefined
      ? ""
      : `${project.model.provider}/${project.model.modelId}`;
  const model =
    modelOn(ownModel, onClaudeCode) ||
    models
      .map((choice) => `${choice.provider}/${choice.modelId}`)
      .find(
        (ref) =>
          onClaudeCode && ref === `claude-code/${project.model?.modelId}`,
      );
  const thinking = Object.entries(THINKING_LABELS).filter(
    ([level]) => !onClaudeCode || !LESS_THAN_CLAUDE_CODE.includes(level),
  );
  const machineSummarize = preferences.value("agent.autoCompaction") !== false;
  return (
    <div className="grid items-start gap-10 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-10">
        <Section title="New conversations">
          <SettingsGroup>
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
          </SettingsGroup>
        </Section>
        <Section title="Context">
          <SettingsGroup>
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
          </SettingsGroup>
        </Section>
        <Section title="Workers">
          <SettingsGroup>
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
          </SettingsGroup>
        </Section>
        {!onClaudeCode && project.isolation === true ? (
          <Section
            title="New worktrees"
            info="A worktree has only what git tracks. This is done in each one before a worker starts there, and again when you change it."
          >
            <TextSetting
              place={`project.newWorktree.copy:${project.id}`}
              label="Copy these files"
              info="Files that git ignores, one on each line, such as .env or config/*.local.json. A folder's name brings all in it. Agents can read them there, as they can in your folder."
              value={(project.newWorktree?.copy ?? []).join("\n")}
              multiline
              onSave={(text) =>
                patch({
                  newWorktree: {
                    ...project.newWorktree,
                    copy: text
                      .split("\n")
                      .map((line) => line.trim())
                      .filter((line) => line !== ""),
                  },
                })
              }
            />
            <TextSetting
              place={`project.newWorktree.run:${project.id}`}
              label="Then run"
              info="One command, such as pnpm install. It has ten minutes. If it fails, the worker starts all the same and is told."
              value={project.newWorktree?.run ?? ""}
              onSave={(run) =>
                patch({ newWorktree: { ...project.newWorktree, run } })
              }
            />
          </Section>
        ) : null}
        <Section title="Instructions">
          <TextSetting
            place={`project.instructions:${project.id}`}
            label="For every conversation in this project"
            value={project.instructions ?? ""}
            multiline
            onDraft={(projectInstructions) =>
              setLeadDraft((draft) => ({ ...draft, projectInstructions }))
            }
            onSave={(instructions) => {
              setLeadDraft(({ projectInstructions: _gone, ...rest }) => rest);
              patch({ instructions });
            }}
          />
          <TextSetting
            place={`project.lead:${project.id}`}
            label="For the Lead only"
            info="lead.md beside the project's notes in the Workstation folder: how its Lead runs this project, read after its profile. The Lead can change it when you ask."
            value={project.lead ?? ""}
            multiline
            onDraft={(lead) => setLeadDraft((draft) => ({ ...draft, lead }))}
            onSave={(lead) => {
              setLeadDraft(({ lead: _gone, ...rest }) => rest);
              patch({ lead });
            }}
          />
          <SettingsGroup>
            <ReadFirst folder={project.folders[0]} />
            <Memory project={project} workspace={workspace} />
          </SettingsGroup>
        </Section>
      </div>
      <PromptView
        name="its Lead"
        target={{ lead: project.id }}
        draft={leadDraft}
        refresh={[project, workspace?.personalization]}
      />
    </div>
  );
}

/** The guide files in the project's main folder. */
function ReadFirst({ folder }: { folder: string | undefined }) {
  const listing = useFetched<{ files?: { name: string }[] }>(
    folder === undefined
      ? undefined
      : `/api/folders?${new URLSearchParams({ path: folder, files: "1", hidden: "1" })}`,
  );
  const guides =
    listing.value === undefined && !listing.failed
      ? undefined
      : (listing.value?.files ?? [])
          .map((file) => file.name)
          .filter((name) => GUIDES.includes(name));
  return (
    <SettingsRow
      label="Agent guides"
      info="Read first by every agent in this project."
    >
      <span className="font-mono text-xs text-muted-foreground">
        {guides === undefined
          ? ""
          : guides.length === 0
            ? "none in the main folder"
            : guides.join(" · ")}
      </span>
    </SettingsRow>
  );
}

function Memory({
  project,
  workspace,
}: {
  project: Project;
  workspace: Workspace | undefined;
}) {
  const [showNotes, setShowNotes] = useState(false);
  const notes = notesFor(workspace, project.id);
  return (
    <>
      <SettingsRow
        label="Memory"
        hint={`${notes.length === 0 ? "No notes yet" : `${notes.length} note${notes.length === 1 ? "" : "s"}`}. Read, edit or forget any of them.`}
      >
        <button
          type="button"
          onClick={() => setShowNotes(!showNotes)}
          className="h-8 rounded-md px-3 text-sm outline-none ring-1 ring-border hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          {showNotes ? "Close memory" : "Open memory"}
        </button>
      </SettingsRow>
      {showNotes ? (
        <div className="rounded-xl bg-card p-2">
          <Notes
            workspace={workspace}
            scope={project.id}
            empty="Nothing yet. The Lead keeps notes as it learns this project."
          />
        </div>
      ) : null}
    </>
  );
}
