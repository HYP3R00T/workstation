// The question an admin tool puts to the owner when Admin mode is too low for it: the call parks like `ask_human`, the
// web app shows it as a card, and a "yes" switches the mode and lets the same call go on in the same turn.

import type { AskQuestion } from "@workstation/protocol";
import type { AdminMode } from "@workstation/protocol/settings";

const TIER_LABELS: Record<Exclude<AdminMode, "off">, string> = {
  read: "Inspect",
  organize: "Organize",
  settings: "Settings",
  full: "Full",
};

/** The mode each admin tool needs; `admin_update_coordinator` needs "full" only to clear, which the tool itself asks for. */
export const REQUIRED_MODE: Record<string, Exclude<AdminMode, "off">> = {
  admin_list: "read",
  admin_get_settings: "read",
  admin_rename: "organize",
  admin_create: "organize",
  admin_update_project: "organize",
  admin_delegate: "organize",
  admin_set_setting: "settings",
  admin_update_coordinator: "settings",
  admin_delete: "full",
};

/** The question for a parked admin call, or undefined for a tool that is not an admin tool. */
export function adminQuestion(
  toolName: string,
  clear?: boolean,
): AskQuestion | undefined {
  if (toolName === "admin_merge")
    return {
      title: "Merge the dev worktree into Workstation?",
      message:
        "Athena's changes on athena/dev get merged after the checks pass, and Core restarts on them; it moves back if Core does not come back healthy. Say yes to merge, now or at the time Athena named.",
      kind: "confirm",
    };
  const required =
    toolName === "admin_update_coordinator" && clear === true
      ? "full"
      : REQUIRED_MODE[toolName];
  if (required === undefined) return undefined;
  return {
    title: `Switch Admin mode to ${TIER_LABELS[required]}?`,
    message: `This action needs Admin mode "${TIER_LABELS[required]}". Say yes and it goes ahead right away.`,
    kind: "confirm",
  };
}
