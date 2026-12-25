// The question an admin tool puts to the owner when Admin mode is too low for it: the call parks like `ask_human`, the
// web app shows it as a card, and a "yes" switches the mode and lets the same call go on in the same turn.

import type { AskQuestion } from "@workstation/protocol";
import {
  type AdminMode,
  settingDefinition,
} from "@workstation/protocol/settings";

type Needed = Exclude<AdminMode, "off">;
type Args = { action?: unknown; clear?: unknown; [name: string]: unknown };

/** Looking is "read"; every other action of the tool is "organize". */
const looksWith =
  (action: string) =>
  (args: Args): Needed =>
    args.action === action ? "read" : "organize";

/** The Admin mode each tool needs, some by what the call does. The tool's own check and its card both read it here. */
const NEEDS = {
  admin_list: "read",
  admin_get_settings: "read",
  admin_remember: "read",
  admin_forget: "read",
  admin_open: "read",
  admin_usage: "read",
  admin_rename: "organize",
  admin_create: "organize",
  admin_update_project: "organize",
  admin_delegate: "organize",
  admin_questions: looksWith("list"),
  admin_work: looksWith("list"),
  admin_review: looksWith("list"),
  admin_dev: looksWith("status"),
  admin_merge: looksWith("list"),
  // It asks on a card of its own, whatever the mode.
  admin_release: "read",
  admin_set_setting: "settings",
  admin_update_coordinator: (args) =>
    args.clear === true ? "full" : "settings",
  admin_cleanup: (args) =>
    args.action === "delete" ? "full" : looksWith("list")(args),
  admin_delete: "full",
} satisfies Record<string, Needed | ((args: Args) => Needed)>;
export type AdminToolName = keyof typeof NEEDS;

export function neededMode(tool: AdminToolName, args: Args): Needed {
  const needs: Needed | ((args: Args) => Needed) = NEEDS[tool];
  return typeof needs === "string" ? needs : needs(args);
}

/** The question for a parked admin call, or undefined for a tool that is not an admin tool. */
export function adminQuestion(
  tool: string,
  args: unknown,
): AskQuestion | undefined {
  if (!Object.hasOwn(NEEDS, tool)) return undefined;
  const given = (args ?? {}) as Args;
  // A merge is confirmed for itself, not for the mode (dev.ts).
  if (
    tool === "admin_merge" &&
    (given.action === "now" || given.action === "schedule")
  )
    return {
      title: "Merge dev into Workstation's main branch?",
      message:
        "The changes on dev are merged once the checks pass, now or at the time Athena named. What you run stays as it is.",
      kind: "confirm",
    };
  const mode = neededMode(tool as AdminToolName, given);
  const setting = settingDefinition("coordinator.adminMode");
  const label =
    (setting?.type === "enum"
      ? setting.options.find((option) => option.value === mode)?.label
      : undefined) ?? mode;
  return {
    title: `Switch Admin mode to ${label}?`,
    message: `This action needs Admin mode "${label}". Say yes and it goes ahead right away.`,
    kind: "confirm",
  };
}
