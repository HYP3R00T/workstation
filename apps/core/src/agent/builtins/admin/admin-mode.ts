// The question an admin tool puts to the owner when Admin mode is too low for it: the call parks like `ask_human`, the
// web app shows it as a card, and a "yes" switches the mode and lets the same call go on in the same turn.

import type { AskQuestion } from "@workstation/protocol";
import {
  type AdminMode,
  settingDefinition,
} from "@workstation/protocol/settings";

type Needed = Exclude<AdminMode, "off">;
type Args = { action?: unknown; clear?: unknown; [name: string]: unknown };

/** These actions only look, which is "read"; every other one of the tool is "organize". */
const looksWith =
  (...actions: string[]) =>
  (args: Args): Needed =>
    actions.includes(String(args.action)) ? "read" : "organize";

/** The Admin mode each tool needs, some by what the call does. The tool's own check and its card both read it here. */
const NEEDS = {
  admin_list: "read",
  admin_delegate: "organize",
  admin_organize: (args) =>
    // Ending a specialist only archives its conversation; its file stays.
    args.action === "delete" && args.kind !== "specialist"
      ? "full"
      : looksWith("list_old")(args),
  admin_work: looksWith("list", "questions"),
  // The owner's own list, which changes nothing else.
  admin_tasks: "read",
  admin_review: looksWith("list"),
  // A release asks on a card of its own, whatever the mode.
  admin_dev: looksWith("status", "scheduled", "release"),
  // A limit of the whole computer's asks on a card of its own, whatever the mode.
  admin_settings: (args) =>
    args.action === "list" || args.action === "limits"
      ? "read"
      : args.action === "limit"
        ? "organize"
        : "settings",
  admin_self: (args) =>
    args.action !== "update"
      ? "read"
      : args.clear === true
        ? "full"
        : "settings",
  // What was spent, for a coordinator.
  trace: "read",
} satisfies Record<string, Needed | ((args: Args) => Needed)>;
type Asking = keyof typeof NEEDS;
export type AdminToolName = Exclude<Asking, "trace">;

export function neededMode(tool: Asking, args: Args): Needed {
  const needs: Needed | ((args: Args) => Needed) = NEEDS[tool];
  return typeof needs === "string" ? needs : needs(args);
}

/** The question for a parked admin call, or undefined for a tool that is not an admin tool. */
export function adminQuestion(
  tool: string,
  args: unknown,
): AskQuestion | undefined {
  const given = (args ?? {}) as Args;
  if (
    !Object.hasOwn(NEEDS, tool) ||
    (tool === "trace" && given.action !== "usage")
  )
    return undefined;
  // A merge is confirmed for itself, not for the mode (dev.ts).
  if (
    tool === "admin_dev" &&
    (given.action === "merge" || given.action === "schedule")
  )
    return {
      title: "Merge dev into Workstation's main branch?",
      message:
        "The changes on dev are merged once the checks pass, now or at the time Athena named. What you run stays as it is.",
      kind: "confirm",
    };
  const mode = neededMode(tool as Asking, given);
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
