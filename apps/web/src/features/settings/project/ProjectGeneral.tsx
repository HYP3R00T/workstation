// A project's page › General: its name, icon and folders, the studios that open here, its saved commands, and what the
// agents here may reach.
import type { Project, UpdateProject } from "@workstation/protocol";
import { Section, SettingsGroup, Switch } from "@workstation/ui";
import { LayoutGridIcon } from "lucide-react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { OpenIn } from "@/components/OpenIn.tsx";
import { OwnLimits } from "@/components/settings/Limits.tsx";
import { NARROW, SettingsRow } from "@/components/settings/layout.tsx";
import { useStudios } from "@/features/apps/studios/runtime.ts";
import { IconPicker } from "@/features/conversation/conversation-list/ProjectDialog.tsx";
import { useShell } from "@/state/window/shell.ts";
import { ProjectComputer } from "./ProjectComputer.tsx";
import { ProjectNetwork } from "./ProjectNetwork.tsx";
import { NameField } from "./project-fields.tsx";
import { SavedCommands } from "./SavedCommands.tsx";

export function ProjectGeneral({
  project,
  patch,
}: {
  project: Project;
  patch: (change: UpdateProject) => void;
}) {
  const shell = useShell();
  const studios = useStudios();
  const here =
    studios.list?.studios.filter((item) => item.projectId === project.id) ?? [];
  return (
    <div className={`${NARROW} flex flex-col gap-10`}>
      <Section title="Project">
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
          onAdd={(paths) => patch({ folders: [...project.folders, ...paths] })}
          onRemove={(path) =>
            patch({
              folders: project.folders.filter((item) => item !== path),
            })
          }
        />
      </Section>
      {here.length === 0 ? null : (
        <Section title="Studios" info="Studios this project can open.">
          <span className="flex flex-wrap gap-1.5">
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
        </Section>
      )}
      <Section title="Commands">
        <SavedCommands
          commands={project.commands ?? []}
          onSave={(commands) => patch({ commands })}
        />
      </Section>
      <OwnLimits kind="project" id={project.id} />
      <Section title="Safety">
        <SettingsGroup>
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
        </SettingsGroup>
      </Section>
    </div>
  );
}
