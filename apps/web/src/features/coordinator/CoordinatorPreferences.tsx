// The coordinator's own Preferences page, in two halves. On the left, its settings: who it is (avatar and name), its
// Admin mode, its folder, its persona and operating text (files in that folder), its workspace folders and tools. On the
// right, the whole prompt it receives, assembled live, which follows what is typed on the left before it is saved.
// Changes save as they are made, like the rest of Preferences; clearing its conversation is the destructive icon at the
// top.
// Its colour is not its own: the app's accent colour is global.
import type {
  CoordinatorProfile,
  InstructionSection,
  UpdateCoordinator,
  Workspace,
} from "@workstation/protocol";
import {
  type AdminMode,
  DEFAULT_ADMIN_MODE,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  GlyphChoice,
  Hint,
  IconButton,
  InfoTip,
  Input,
  Label,
  PickerGroup,
  SettingsGroup,
  SettingsRow,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import {
  ChevronRightIcon,
  EraserIcon,
  PlusIcon,
  RefreshCwIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { OpenIn } from "@/components/OpenIn.tsx";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { Part, useDraft, Words } from "@/features/personalization/parts.tsx";
import { DeclaredRows } from "@/features/preferences/rows.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { PromptView } from "@/features/setup/PromptView.tsx";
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

export function CoordinatorPreferences({
  profile,
  workspace,
  onTab,
}: {
  profile: CoordinatorProfile | undefined;
  workspace?: Workspace | undefined;
  /** Opens another Preferences page: the Agents page, where her profile is. */
  onTab?: ((tab: PreferenceTab) => void) | undefined;
}) {
  if (profile === undefined) return null;
  return <ProfileForm profile={profile} workspace={workspace} onTab={onTab} />;
}

function ProfileForm({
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
  const [draft, setDraft] = useState<Draft>({});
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
      <div className="grid min-w-0 gap-6">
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
        {problem !== undefined ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}
        <SettingsGroup>
          {onTab === undefined ? null : (
            <SettingsRow
              label="Profile"
              info="Athena is a profile, like the coordinator and the worker: the file says who she is and which tools she has. Her name, face and your instructions on this page fill it in. To change the rest, copy the profile on the Agents page: your file replaces it."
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
        </SettingsGroup>
        <SettingsGroup>
          <DeclaredRows
            keys={["coordinator.learning", "coordinator.improvements"]}
          />
        </SettingsGroup>
        <Instructions profile={profile} save={save} onDraft={setDraft} />
        <AthenaTools
          name={profile.name}
          onChange={() => setRevision((count) => count + 1)}
        />
      </div>
      <PromptView
        name={profile.name}
        target="coordinator"
        draft={draft}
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

/** Unsaved words on the left, which the prompt on the right shows as they are typed. */
type Draft = {
  instructions?: string;
  sections?: InstructionSection[];
  operating?: string;
};

/**
 * Her own words, on the left under her settings: persona.md (her general instructions and the sections the owner
 * added) and operating.md (how she works). Each box saves when the cursor leaves it, and reports what is typed so the
 * prompt on the right follows.
 */
function Instructions({
  profile,
  save,
  onDraft,
}: {
  profile: CoordinatorProfile;
  save: (patch: UpdateCoordinator) => Promise<void>;
  onDraft: (change: (draft: Draft) => Draft) => void;
}) {
  const sections = profile.sections ?? [];
  const change = (id: string, patch: Partial<InstructionSection>) => {
    onDraft(({ sections: _gone, ...rest }) => rest);
    void save({
      sections: sections.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    });
  };
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex h-7 items-center gap-1">
        <h3 className="text-sm font-medium">{profile.name}'s persona</h3>
        <InfoTip label="About her persona">
          persona.md in her folder: her voice, personality and focus. Each
          section is a "## " heading in the file.
        </InfoTip>
      </div>
      <Part title="Instructions">
        <Words
          label="Instructions"
          saved={profile.instructions ?? ""}
          placeholder={`What ${profile.name} should focus on, and how to handle or delegate work`}
          onDraft={(instructions) =>
            onDraft((draft) => ({ ...draft, instructions }))
          }
          onSave={(instructions) => {
            onDraft(({ instructions: _gone, ...rest }) => rest);
            void save({ instructions });
          }}
        />
      </Part>
      {sections.map((section) => (
        <Part
          key={section.id}
          title={
            <Title
              saved={section.title}
              onSave={(title) => change(section.id, { title })}
            />
          }
          action={
            <IconButton
              danger
              label={`Remove ${section.title}`}
              onClick={() =>
                void save({
                  sections: sections.filter((item) => item.id !== section.id),
                })
              }
            >
              <Trash2Icon />
            </IconButton>
          }
        >
          <Words
            label={section.title}
            saved={section.text}
            placeholder="What it should know or do"
            onDraft={(text) =>
              onDraft((draft) => ({
                ...draft,
                sections: (draft.sections ?? sections).map((item) =>
                  item.id === section.id ? { ...item, text } : item,
                ),
              }))
            }
            onSave={(text) => change(section.id, { text })}
          />
        </Part>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={sections.length >= 20}
        onClick={() =>
          void save({
            sections: [
              ...sections,
              {
                id: crypto.randomUUID().slice(0, 8),
                title: "New section",
                text: "",
              },
            ],
          })
        }
      >
        <PlusIcon />
        Add a section
      </Button>
      <Part
        title={
          <span className="inline-flex items-center gap-1">
            How {profile.name} works
            <InfoTip label="About operating.md">
              operating.md in her folder: her profile, frontmatter and all.
              Workstation's updates never overwrite it.
            </InfoTip>
          </span>
        }
        action={
          profile.operatingOutdated === true ? (
            <span className="inline-flex items-center gap-0.5">
              <InfoTip label="Workstation's version changed">
                Workstation's built-in version changed since this file was made.
                Replace it with the new one; yours stays in your git history if
                you track your folder.
              </InfoTip>
              <IconButton
                label="Replace with Workstation's new version"
                onClick={() => void save({ resetOperating: true })}
              >
                <RefreshCwIcon />
              </IconButton>
            </span>
          ) : undefined
        }
      >
        <Words
          label="operating.md"
          saved={profile.operating ?? ""}
          placeholder="How she works"
          onDraft={(operating) => onDraft((draft) => ({ ...draft, operating }))}
          onSave={(operating) => {
            onDraft(({ operating: _gone, ...rest }) => rest);
            void save({ operating });
          }}
        />
      </Part>
    </div>
  );
}

/** An added section's title, saved when the cursor leaves it; an empty one goes back to what it was. */
function Title({
  saved,
  onSave,
}: {
  saved: string;
  onSave: (title: string) => void;
}) {
  const { draft, setDraft, focus, blur } = useDraft(saved);
  return (
    <input
      aria-label="Section title"
      value={draft}
      maxLength={80}
      onFocus={focus}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        blur();
        const title = draft.trim();
        if (title === "") setDraft(saved);
        else if (title !== saved) onSave(title);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className="w-full min-w-0 bg-transparent text-sm font-medium outline-none"
    />
  );
}
