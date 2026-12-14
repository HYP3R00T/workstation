// A change a coordinator made to the running Workstation, as a card in its conversation: what it did (rename, delete,
// create, update, list), the target it named, and the result Core reported, which says exactly what changed or was
// removed. A refusal, such as a project coordinator reaching outside its project, shows as a failed card.

import type { AdminMode } from "@workstation/protocol/settings";
import { Button, cn, Spinner } from "@workstation/ui";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleAlertIcon,
  ListIcon,
  PanelRightOpenIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import { useShell } from "@/app/shell.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import type { ToolStep } from "./ToolSteps.tsx";

export const ADMIN_STEPS = new Set([
  "admin_list",
  "admin_rename",
  "admin_delete",
  "admin_create",
  "admin_update_project",
  "admin_get_settings",
  "admin_set_setting",
  "admin_delegate",
  "admin_update_coordinator",
]);

const ACTIONS: Record<string, { label: string; Icon: typeof ListIcon }> = {
  admin_list: { label: "List", Icon: ListIcon },
  admin_rename: { label: "Rename", Icon: PencilIcon },
  admin_delete: { label: "Delete", Icon: Trash2Icon },
  admin_create: { label: "Create", Icon: PlusIcon },
  admin_update_project: { label: "Update project", Icon: SettingsIcon },
  admin_get_settings: { label: "Inspect settings", Icon: ListIcon },
  admin_set_setting: { label: "Change setting", Icon: SlidersHorizontalIcon },
  admin_delegate: { label: "Delegate", Icon: ArrowUpRightIcon },
  admin_update_coordinator: {
    label: "Update coordinator",
    Icon: SettingsIcon,
  },
};

const TIER_LABELS: Record<Exclude<AdminMode, "off">, string> = {
  read: "Inspect",
  organize: "Organize",
  settings: "Settings",
  full: "Full",
};

const REQUIRED_FOR_TOOL: Record<string, Exclude<AdminMode, "off">> = {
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

function requiredModeForError(
  toolName: string,
  text: string,
): Exclude<AdminMode, "off"> | undefined {
  const match = text.match(/requires "(read|organize|settings|full)" mode/);
  if (match) return match[1] as Exclude<AdminMode, "off">;
  if (text.startsWith("Admin mode is off.")) {
    return REQUIRED_FOR_TOOL[toolName] ?? "organize";
  }
  return undefined;
}

export function AdminCard({ step }: { step: ToolStep }) {
  const shell = useShell();
  const preferences = usePreferences();
  const action = ACTIONS[step.name] ?? { label: step.name, Icon: SettingsIcon };
  const running = step.running === true;
  const failed = step.result?.isError === true;
  const kind = (() => {
    try {
      const args = JSON.parse(step.arguments?.text ?? "{}") as {
        kind?: unknown;
      };
      return typeof args.kind === "string" ? args.kind : "";
    } catch {
      return "";
    }
  })();
  const rawOutput = step.result?.output.text ?? "";
  const conversationMatch = rawOutput.match(/\[conversation:(\d+)\]/);
  const delegatedId =
    !failed && conversationMatch ? Number(conversationMatch[1]) : undefined;
  const displayOutput = rawOutput.replace(/\s*\[conversation:\d+\]/g, "");
  const requiredMode = failed
    ? requiredModeForError(step.name, rawOutput)
    : undefined;
  const currentMode = preferences.preferences?.values["coordinator.adminMode"];
  const alreadySwitched =
    requiredMode !== undefined && currentMode === requiredMode;
  const Icon = failed ? CircleAlertIcon : action.Icon;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border border-border/75 bg-card/50 px-3 py-2.5 text-sm",
        failed && "border-destructive/40 text-destructive",
      )}
    >
      <span className="mt-0.5 shrink-0">
        {running ? (
          <Spinner className="size-4" />
        ) : (
          <Icon
            className={cn(
              "size-4",
              !failed && step.name === "admin_delete"
                ? "text-destructive"
                : !failed && "text-muted-foreground",
            )}
          />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-medium">
          {action.label}
          {kind === "" ? "" : ` ${kind}`}
        </span>
        {step.result === undefined ? null : (
          <span className="mt-0.5 block break-words whitespace-pre-wrap text-muted-foreground">
            {displayOutput}
          </span>
        )}
        {delegatedId === undefined ? null : (
          <div className="mt-2">
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                shell.closePreferences();
                window.dispatchEvent(
                  new CustomEvent("workstation:open-conversation", {
                    detail: delegatedId,
                  }),
                );
              }}
            >
              <PanelRightOpenIcon className="size-3.5" />
              Open conversation
            </Button>
          </div>
        )}
        {requiredMode === undefined ? null : (
          <div className="mt-2">
            {alreadySwitched ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckIcon className="size-3.5 text-primary" />
                Admin mode set to {TIER_LABELS[requiredMode]}
              </span>
            ) : (
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  void preferences.set("coordinator.adminMode", requiredMode);
                }}
              >
                <ShieldCheckIcon className="size-3.5" />
                Switch to {TIER_LABELS[requiredMode]}
              </Button>
            )}
          </div>
        )}
      </span>
    </div>
  );
}
