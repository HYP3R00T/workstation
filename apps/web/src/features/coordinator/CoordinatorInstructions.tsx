// The instructions Athena works by, and the owner's own words for her.

import type {
  CoordinatorProfile,
  InstructionSection,
  UpdateCoordinator,
} from "@workstation/protocol";
import type { AdminMode } from "@workstation/protocol/settings";
import { Button, IconButton, InfoTip } from "@workstation/ui";
import { PlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { Part, Words } from "@/features/personalization/parts.tsx";
import { Title } from "./SectionTitle.tsx";

export const ADMIN_MODE_OPTIONS: {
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

/** Unsaved words on the left, which the prompt on the right shows as they are typed. */
export type Draft = {
  instructions?: string;
  sections?: InstructionSection[];
  operating?: string;
};

/**
 * Her own words, on the left under her settings: persona.md (her general instructions and the sections the owner
 * added) and operating.md (how she works). Each box saves when the cursor leaves it, and reports what is typed so the
 * prompt on the right follows.
 */
export function Instructions({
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
          place="coordinator.instructions"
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
            place={`coordinator.section:${section.id}`}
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
          profile.operatingClashed === true ? (
            <IconButton
              label="Replace with Workstation's new version"
              onClick={() => void save({ resetOperating: true })}
            >
              <RefreshCwIcon />
            </IconButton>
          ) : undefined
        }
      >
        {profile.operatingClashed === true ? (
          <p role="status" className="mb-2 text-xs text-warning">
            An update and an edit of yours changed the same lines, so both are
            in here. {profile.name} tidies it at the next message, or edit it
            here.
          </p>
        ) : null}
        <Words
          place="coordinator.operating"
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
