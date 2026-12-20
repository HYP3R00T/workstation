// The part of a project's settings that says how it runs, as the mockup lays it out: the model its coordinator
// delegates with, the mode new threads start in, what the coordinator remembers, the studios that open here, and the
// guide files every agent in it reads first.
import type {
  ConversationMode,
  Project,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import { ToggleGroup, ToggleGroupItem } from "@workstation/ui";
import { LayoutGridIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { Notes, notesFor } from "@/features/memory/Notes.tsx";
import { pickerChoices } from "@/features/models/ModelPicker.tsx";
import { chooseModel } from "@/features/models/ThinkingPicker.tsx";
import { SettingSelect, SettingsRow } from "@/features/preferences/layout.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { useStudios } from "@/features/studios/runtime.ts";

const GUIDES = ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".cursorrules"];
const NONE = "none";

export function ProjectHow({
  project,
  workspace,
  providers,
}: {
  project: Project;
  workspace: Workspace | undefined;
  providers: ProviderState | undefined;
}) {
  const shell = useShell();
  const preferences = usePreferences();
  const studios = useStudios();
  const [guides, setGuides] = useState<string[]>();
  const [showNotes, setShowNotes] = useState(false);
  const folder = project.folders[0];
  useEffect(() => {
    if (folder === undefined) return;
    void fetch(
      `/api/folders?${new URLSearchParams({ path: folder, files: "1", hidden: "1" })}`,
    )
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { files?: { name: string }[] } | undefined) =>
        setGuides(
          (body?.files ?? [])
            .map((file) => file.name)
            .filter((name) => GUIDES.includes(name)),
        ),
      )
      .catch(() => setGuides([]));
  }, [folder]);
  const coordinator = workspace?.conversations.find(
    (item) => item.id === project.coordinator,
  );
  const models =
    providers === undefined
      ? []
      : pickerChoices(
          providers,
          (preferences.value("models.enabled") as string[]) ?? [],
        );
  const notes = notesFor(workspace, project.id);
  const here =
    studios.list?.studios.filter((item) => item.projectId === project.id) ?? [];
  return (
    <section aria-label="How it runs" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">How it runs</h3>
      <SettingsRow
        label="Coordinator model"
        info="Used for delegating. Threads choose their own."
      >
        {coordinator === undefined ? (
          <span className="text-xs text-muted-foreground">
            No coordinator yet
          </span>
        ) : (
          <SettingSelect
            label="Coordinator model"
            value={`${coordinator.model.provider}/${coordinator.model.modelId}`}
            items={models.map((choice) => ({
              value: `${choice.provider}/${choice.modelId}`,
              label: choice.name,
            }))}
            onChange={(value) => {
              const choice = models.find(
                (item) => `${item.provider}/${item.modelId}` === value,
              );
              if (choice !== undefined)
                void chooseModel(
                  { provider: choice.provider, modelId: choice.modelId },
                  coordinator.id,
                );
            }}
          />
        )}
      </SettingsRow>
      <SettingsRow
        label="Default thread mode"
        info="How much freedom new threads start with."
      >
        <ToggleGroup
          variant="segmented"
          aria-label="Default thread mode"
          value={[project.mode ?? NONE]}
          onValueChange={(next) => {
            const value = next[0];
            if (value !== undefined)
              void workspaceApi.updateProject(project.id, {
                mode: value === NONE ? null : (value as ConversationMode),
              });
          }}
        >
          {[
            { value: "plan", label: "Plan" },
            { value: "ask", label: "Ask" },
            { value: "execute", label: "Execute" },
            { value: NONE, label: "None" },
          ].map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingsRow>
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
            empty="Nothing yet. The coordinator keeps notes as it learns this project."
          />
        </div>
      ) : null}
      <SettingsRow
        label="Studios"
        info="Studios this project can open, and their data folders."
      >
        {here.length === 0 ? (
          <span className="text-xs text-muted-foreground">None</span>
        ) : (
          <span className="flex flex-wrap justify-end gap-1.5">
            {here.map((studio) => (
              <button
                key={studio.id}
                type="button"
                onClick={() => shell.selectActivity("studios")}
                className="flex h-7 items-center gap-1.5 rounded-md bg-muted px-2 text-xs outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LayoutGridIcon className="size-3.5" />
                {studio.name}
              </button>
            ))}
          </span>
        )}
      </SettingsRow>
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
    </section>
  );
}
