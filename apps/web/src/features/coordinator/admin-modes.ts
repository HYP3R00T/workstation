// What each Admin mode lets the coordinator do, in words.
import type { AdminMode } from "@workstation/protocol/settings";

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
