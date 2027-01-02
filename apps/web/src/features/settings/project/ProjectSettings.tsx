// A project's settings, as a page of Preferences under This computer › Projects, in the same three parts as the computer's
// own pages: General, Conversations and Abilities. What it sets counts here over the computer's.
import type {
  ProviderState,
  UpdateProject,
  Workspace,
} from "@workstation/protocol";
import { ErrorLine, IconButton, Segmented } from "@workstation/ui";
import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { Crumbs } from "@/features/settings/preferences/Crumbs.tsx";
import { GROUP_TITLES } from "@/features/settings/preferences/group-titles.ts";
import {
  closeProjectSettings,
  openProjectSettings,
  type ProjectSettingsTab,
  useProjectSettingsTab,
} from "@/state/window/project-settings.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import { ProjectConversations } from "./ProjectConversations.tsx";
import { ProjectGeneral } from "./ProjectGeneral.tsx";
import { ProjectToolsSkills } from "./ProjectToolsSkills.tsx";

const TABS: readonly { value: ProjectSettingsTab; label: string }[] = [
  { value: "general", label: "General" },
  { value: "conversations", label: "Conversations" },
  { value: "abilities", label: "Abilities" },
];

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
  const tab = useProjectSettingsTab();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [error, setError] = useState<string>();
  const patch = (change: UpdateProject) => {
    if (project === undefined) return;
    setError(undefined);
    void workspaceApi.updateProject(project.id, change).then(setError);
  };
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
        <Crumbs
          items={[GROUP_TITLES.computer, GROUP_TITLES.projects, project.name]}
        />
        <div className="flex-1" />
        <IconButton
          danger
          label="Delete project"
          onClick={() =>
            setConfirm({
              title: `Delete ${project.name}?`,
              description: `${conversations === 1 ? "Its conversation" : `Its ${conversations} conversations`} and schedules go too. Files stay.`,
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
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 max-[900px]:px-4">
        <div className="flex flex-col gap-8">
          <Segmented
            label={`Part of ${project.name}'s settings`}
            value={tab}
            options={TABS}
            onChange={(next) => openProjectSettings(project.id, next)}
          />
          <ErrorLine className="text-sm">{error}</ErrorLine>
          {tab === "general" ? (
            <ProjectGeneral key={project.id} project={project} patch={patch} />
          ) : tab === "conversations" ? (
            <ProjectConversations
              key={project.id}
              project={project}
              patch={patch}
              workspace={workspace}
              providers={providers}
            />
          ) : (
            <ProjectToolsSkills key={project.id} project={project} />
          )}
        </div>
      </div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </section>
  );
}
