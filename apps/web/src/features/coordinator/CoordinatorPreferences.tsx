// The coordinator's own Preferences page: who it is (avatar and name, one compact block), how it talks, and the owner's
// instructions for it. Changes save as they are made, like the rest of Preferences; clearing its conversation is the
// destructive icon at the top right. Its colour is not its own: the app's accent colour is global.
import type {
  CoordinatorProfile,
  CoordinatorTone,
  UpdateCoordinator,
  Workspace,
} from "@workstation/protocol";
import type { AdminMode } from "@workstation/protocol/settings";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ComingSoonRow,
  GlyphChoice,
  Hint,
  IconButton,
  Input,
  Label,
  PickerGroup,
  SettingsGroup,
  SettingsRow,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { ChevronRightIcon, EraserIcon } from "lucide-react";
import { useState } from "react";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { Notes } from "@/features/memory/Notes.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { AthenaTools } from "./AthenaTools.tsx";
import { AVATAR_SEEDS, Avatar } from "./Avatar.tsx";

const ADMIN_MODE_OPTIONS: {
  value: AdminMode;
  label: string;
  hint: string;
  allows: string;
  blocks: string;
  bestFor: string;
}[] = [
  {
    value: "off",
    label: "Off",
    hint: "No admin actions allowed.",
    allows:
      "Conversational help and any non-admin tools you enabled (such as reading workspace folders).",
    blocks:
      "All admin tools: listing, inspecting settings, creating, renaming, updating, changing settings, and deleting.",
    bestFor:
      "Using the coordinator strictly as a chat assistant with zero workspace control.",
  },
  {
    value: "read",
    label: "Inspect",
    hint: "Read-only visibility into projects and settings.",
    allows:
      'List projects, sections, and conversations ("admin_list") and inspect machine settings ("admin_get_settings").',
    blocks: "Any workspace, project, conversation, or settings changes.",
    bestFor:
      'Asking "what projects, icons, or settings do I currently have?" safely.',
  },
  {
    value: "organize",
    label: "Organize",
    hint: "Create, rename, and update projects, sections, and conversations.",
    allows:
      "Everything in Inspect, plus creating projects/sections, renaming items, and updating project icons, colors, instructions, auto-compaction, or folders.",
    blocks:
      "Changing machine-wide Preferences (admin_set_setting) and deleting any conversation, section, or project.",
    bestFor:
      "Day-to-day project organization—tidying sections or changing icons and colors—without risking deletions.",
  },
  {
    value: "settings",
    label: "Settings",
    hint: "Organize + change Workstation machine settings.",
    allows:
      "Everything in Organize, plus updating Workstation machine preferences (such as log level, auto-compaction defaults, or queue behavior).",
    blocks:
      "Deleting conversations, sections, or projects, and modifying Admin mode itself.",
    bestFor:
      "Letting the coordinator configure Workstation preferences for you while still blocking destructive deletes.",
  },
  {
    value: "full",
    label: "Full",
    hint: "Everything above plus deleting conversations, sections, and projects.",
    allows:
      "Everything in Settings, plus deleting conversations, sections, and projects on request.",
    blocks:
      "Changing Admin mode itself (owner-only in Preferences) and editing Workstation's own source code.",
    bestFor:
      "Full administrative control when you want the coordinator to clean up or delete items as well.",
  },
];

export const TONE_OPTIONS: { value: CoordinatorTone; label: string }[] = [
  { value: "default", label: "Plain" },
  { value: "concise", label: "Brief" },
  { value: "friendly", label: "Warm" },
  { value: "formal", label: "Formal" },
];
export const TONE_LINES: Record<CoordinatorTone, string> = {
  default: "Says what is needed, in ordinary sentences.",
  concise: "Short answers, no small talk.",
  friendly: "Short sentences, says good morning, never fills silence.",
  formal: "Complete sentences, measured, no jokes.",
};

export function CoordinatorPreferences({
  profile,
  workspace,
}: {
  profile: CoordinatorProfile | undefined;
  workspace?: Workspace | undefined;
}) {
  if (profile === undefined) return null;
  return (
    <ProfileForm
      key={JSON.stringify(profile)}
      profile={profile}
      workspace={workspace}
    />
  );
}

function ProfileForm({
  profile,
  workspace,
}: {
  profile: CoordinatorProfile;
  workspace: Workspace | undefined;
}) {
  const [name, setName] = useState(profile.name);
  const [instructions, setInstructions] = useState(profile.instructions ?? "");
  const [problem, setProblem] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const save = async (patch: UpdateCoordinator) => {
    setProblem(await workspaceApi.updateCoordinator(patch));
  };
  const saveName = () => {
    const next = name.trim();
    if (next === "") setName(profile.name);
    else if (next !== profile.name) void save({ name: next });
  };
  const saveInstructions = () => {
    if (instructions !== (profile.instructions ?? ""))
      void save({ instructions });
  };
  const preferences = usePreferences();
  const adminMode =
    (preferences.value("coordinator.adminMode") as AdminMode | undefined) ??
    "full";
  const selectedMode =
    ADMIN_MODE_OPTIONS.find((item) => item.value === adminMode) ??
    ADMIN_MODE_OPTIONS[4];
  return (
    <div className="grid gap-6">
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
        <Label>Avatar</Label>
        <PickerGroup
          label="Avatar"
          value={profile.avatar}
          onChange={(next) => void save({ avatar: next })}
        >
          {[
            ...(AVATAR_SEEDS.some((seed) => seed === profile.avatar)
              ? []
              : [profile.avatar]),
            ...AVATAR_SEEDS,
          ].map((avatar) => (
            <GlyphChoice
              key={avatar}
              value={avatar}
              name={avatar}
              chosen={avatar === profile.avatar}
              large
            >
              <Avatar
                avatar={avatar}
                color={profile.color}
                className="size-9"
              />
            </GlyphChoice>
          ))}
        </PickerGroup>
      </div>
      <div className="grid gap-2">
        <Label>How {profile.name} talks to you</Label>
        <ToggleGroup
          variant="segmented"
          aria-label="Tone"
          value={[profile.tone ?? "default"]}
          onValueChange={(next) => {
            const tone = next[0];
            if (tone !== undefined) void save({ tone });
          }}
          className="self-start"
        >
          {TONE_OPTIONS.map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">
          {TONE_LINES[profile.tone ?? "default"]}
        </p>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="coordinator-instructions">Instructions</Label>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Defaults to a neutral voice without assuming gender. Add personality,
          tone, or routing preferences here (for example, how to delegate
          project vs. standalone tasks).
        </p>
        <Textarea
          id="coordinator-instructions"
          value={instructions}
          maxLength={20_000}
          rows={8}
          placeholder="What to focus on, personality or tone, and how to handle or delegate work"
          onChange={(event) => setInstructions(event.target.value)}
          onBlur={saveInstructions}
        />
      </div>
      {problem !== undefined ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <SettingsGroup>
        <SettingsRow
          label="Admin mode"
          hint="Sets the maximum blast radius for the global coordinator."
          wide
        >
          <ToggleGroup
            variant="segmented"
            aria-label="Admin mode"
            value={[adminMode]}
            onValueChange={(values) => {
              const next = values[0];
              if (next !== undefined)
                void preferences.set("coordinator.adminMode", next);
            }}
          >
            {ADMIN_MODE_OPTIONS.map((option) => (
              <Hint
                key={option.value}
                label={option.hint}
                render={<ToggleGroupItem value={option.value} />}
              >
                {option.label}
              </Hint>
            ))}
          </ToggleGroup>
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
              <dl className="grid gap-2 border-t border-border/50 bg-muted/20 px-4 py-3 text-xs">
                <div className="grid grid-cols-[4.5rem_1fr] gap-2">
                  <dt className="font-medium text-foreground/85">Allows</dt>
                  <dd className="text-muted-foreground">
                    {selectedMode.allows}
                  </dd>
                </div>
                <div className="grid grid-cols-[4.5rem_1fr] gap-2">
                  <dt className="font-medium text-foreground/85">Blocks</dt>
                  <dd className="text-muted-foreground">
                    {selectedMode.blocks}
                  </dd>
                </div>
                <div className="grid grid-cols-[4.5rem_1fr] gap-2">
                  <dt className="font-medium text-foreground/85">Best for</dt>
                  <dd className="text-muted-foreground">
                    {selectedMode.bestFor}
                  </dd>
                </div>
              </dl>
            )}
          </CollapsibleContent>
        </Collapsible>
      </SettingsGroup>
      <div className="grid gap-2">
        <Label>What {profile.name} remembers</Label>
        <p className="text-xs text-muted-foreground">
          Notes {profile.name} keeps between conversations. They are in every
          answer; rewrite or remove any. Facts about you live here too.
        </p>
        <div className="rounded-xl bg-card p-2">
          <Notes
            workspace={workspace}
            scope="global"
            empty={`Nothing yet. ${profile.name} keeps notes as they learn how you work.`}
          />
        </div>
        <SettingsGroup>
          <ComingSoonRow
            label="How memory works"
            hint="Which notes are kept, what gets forgotten, and what project coordinators remember. Still being decided."
          />
        </SettingsGroup>
      </div>
      <AthenaTools name={profile.name} />
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}
