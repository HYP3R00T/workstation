// A change a coordinator made to the running Workstation, as a card in its conversation: what it did (rename, delete,
// create, update, list), the target it named, and the result Core reported, which says exactly what changed or was
// removed. A refusal, such as a project coordinator reaching outside its project, shows as a failed card.

import { Button, cn, Spinner } from "@workstation/ui";
import {
  ArrowUpRightIcon,
  CircleAlertIcon,
  ListIcon,
  PanelRightOpenIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import { useShell } from "@/app/shell-context.ts";
import type { ToolStep } from "./ToolSteps.tsx";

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

/** The admin tools drawn as cards; the others show as ordinary steps. */
export const ADMIN_STEPS = new Set(Object.keys(ACTIONS));

export function AdminCard({ step }: { step: ToolStep }) {
  const shell = useShell();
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
  const Icon = failed ? CircleAlertIcon : action.Icon;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-xl bg-muted/40 px-3 py-2.5 text-sm",
        failed && "bg-destructive/10 text-destructive",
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
      </span>
    </div>
  );
}
