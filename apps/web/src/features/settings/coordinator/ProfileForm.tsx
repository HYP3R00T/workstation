// Athena's name, face and manner.

import type {
  CoordinatorProfile,
  UpdateCoordinator,
  Workspace,
} from "@workstation/protocol";
import {
  type AdminMode,
  DEFAULT_ADMIN_MODE,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ErrorLine,
  IconButton,
  Input,
  Label,
  Segmented,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import {
  ChevronRightIcon,
  EraserIcon,
  RotateCcwIcon,
  SquareArrowOutUpRightIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { Avatar } from "@/components/faces/Avatar.tsx";
import { FacePicker } from "@/components/faces/FacePicker.tsx";
import { OpenFile, OpenIn } from "@/components/OpenIn.tsx";
import { PromptView } from "@/features/conversation/context/PromptView.tsx";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import { AthenaTools } from "./AthenaTools.tsx";
import { ADMIN_MODE_OPTIONS } from "./admin-modes.ts";

export function ProfileForm({
  profile,
  workspace,
  onTab,
}: {
  profile: CoordinatorProfile;
  workspace: Workspace | undefined;
  onTab: ((tab: PreferenceTab) => void) | undefined;
}) {
  const [name, setName] = useState(profile.name);
  useEffect(() => setName(profile.name), [profile.name]);
  const [problem, setProblem] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [revision, setRevision] = useState(0);
  const save = async (patch: UpdateCoordinator) => {
    setProblem(await workspaceApi.updateCoordinator(patch));
  };
  const saveName = () => {
    const next = name.trim();
    if (next === "") setName(profile.name);
    else if (next !== profile.name) void save({ name: next });
  };
  const preferences = usePreferences();
  const adminMode =
    (preferences.value("coordinator.adminMode") as AdminMode | undefined) ??
    DEFAULT_ADMIN_MODE;
  const selectedMode =
    ADMIN_MODE_OPTIONS.find((item) => item.value === adminMode) ??
    ADMIN_MODE_OPTIONS.find((item) => item.value === DEFAULT_ADMIN_MODE);
  return (
    <div className="grid items-start gap-8 lg:grid-cols-2">
      <div className="grid min-w-0 grid-cols-1 gap-6">
        <div className="flex items-center gap-3">
          <Avatar
            avatar={profile.avatar}
            color={profile.color}
            className="size-12 shrink-0"
          />
          <div className="grid min-w-0 max-w-sm flex-1 gap-1">
            <Label htmlFor="coordinator-name" className="sr-only">
              Name
            </Label>
            <Input
              id="coordinator-name"
              value={name}
              maxLength={40}
              className="h-9 text-base font-medium"
              onChange={(event) => setName(event.target.value)}
              onBlur={saveName}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </div>
          <div className="flex-1" />
          <IconButton
            danger
            label={`Clear ${profile.name}'s conversation`}
            onClick={() =>
              setConfirm({
                title: `Clear ${profile.name}'s conversation?`,
                description: "It starts over with no messages.",
                confirm: "Clear",
                run: workspaceApi.clearCoordinator,
              })
            }
          >
            <EraserIcon />
          </IconButton>
        </div>
        <div className="grid gap-2">
          <Label>Face</Label>
          <FacePicker
            value={profile.avatar}
            color={profile.color}
            onChange={(avatar) => void save({ avatar })}
          />
        </div>
        {problem !== undefined ? (
          <ErrorLine className="text-sm">{problem}</ErrorLine>
        ) : null}
        <SettingsGroup>
          {onTab === undefined ? null : (
            <SettingsRow
              label="Profile"
              info="Athena is a profile, like the Lead and the worker: the file says who she is and which tools she has. Her name and face on this page fill it in, and persona.md in her folder says how she is. To change the rest, copy the profile on the Agents page: your file replaces it."
            >
              <IconButton
                label="Open Athena's profile on the Agents page"
                onClick={() => onTab("agentdefs")}
              >
                <SquareArrowOutUpRightIcon />
              </IconButton>
            </SettingsRow>
          )}
          <SettingsRow
            label="Admin mode"
            info="Sets the maximum blast radius for the global coordinator."
            wide
          >
            <Segmented
              label="Admin mode"
              value={adminMode}
              options={ADMIN_MODE_OPTIONS}
              onChange={(next) =>
                void preferences.set("coordinator.adminMode", next)
              }
            />
          </SettingsRow>
          <Collapsible>
            <CollapsibleTrigger className="group/admin-details flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <ChevronRightIcon className="size-3.5 shrink-0 transition-transform duration-(--motion-duration) group-data-[panel-open]/admin-details:rotate-90" />
              <span className="font-medium text-foreground/85">
                {selectedMode?.label}
              </span>
              <span className="truncate">— {selectedMode?.hint}</span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              {selectedMode === undefined ? null : (
                <dl className="grid gap-2 bg-muted/20 px-4 py-3 text-xs">
                  {(
                    [
                      ["Allows", selectedMode.allows],
                      ["Blocks", selectedMode.blocks],
                      ["Best for", selectedMode.bestFor],
                    ] as const
                  ).map(([term, text]) => (
                    <div
                      key={term}
                      className="grid grid-cols-[4.5rem_1fr] gap-2"
                    >
                      <dt className="font-medium text-foreground/85">{term}</dt>
                      <dd className="text-muted-foreground">{text}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </CollapsibleContent>
          </Collapsible>
        </SettingsGroup>
        <SettingsGroup>
          <SettingsRow
            label="Folder"
            info={`${profile.folder ?? "Her folder"}: persona.md, operating.md, notes.md and topics/. Edit them anywhere. They are part of your own folder: track it with git to keep their history.`}
          >
            <OpenIn folder={profile.folder} />
          </SettingsRow>
          {profile.operatingClashed === true ? (
            <div role="status" className="flex items-center gap-4 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <TriangleAlertIcon
                    aria-hidden
                    className="size-4 shrink-0 text-warning"
                  />
                  Two versions in operating.md
                </p>
                <p className="text-xs text-muted-foreground">
                  An update and an edit of yours changed the same lines, so both
                  are in the file. {profile.name} tidies it at the next message,
                  or edit it yourself.
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-0.5">
                {profile.folder === undefined ? null : (
                  <OpenFile path={`${profile.folder}/operating.md`} />
                )}
                <IconButton
                  label="Replace with Workstation's new version"
                  onClick={() =>
                    setConfirm({
                      title: "Replace operating.md?",
                      description:
                        "Workstation's new version takes its place. Your edits in this file go.",
                      confirm: "Replace",
                      run: () =>
                        workspaceApi.updateCoordinator({
                          resetOperating: true,
                        }),
                    })
                  }
                >
                  <RotateCcwIcon />
                </IconButton>
              </span>
            </div>
          ) : null}
        </SettingsGroup>
        <AthenaTools
          name={profile.name}
          onChange={() => setRevision((count) => count + 1)}
        />
      </div>
      <PromptView
        name={profile.name}
        target="coordinator"
        refresh={[
          profile,
          workspace?.projects,
          workspace?.personalization,
          revision,
        ]}
      />
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}
