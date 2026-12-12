// A change a coordinator made to the running Workstation, as a card in its conversation: what it did (rename, delete,
// create, update, list), the target it named, and the result Core reported, which says exactly what changed or was
// removed. A refusal, such as a project coordinator reaching outside its project, shows as a failed card.
import {
  CircleAlertIcon,
  ListIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
} from "lucide-react";
import { Spinner } from "@/components/ui/spinner.tsx";
import { cn } from "@/lib/utils.ts";
import type { ToolStep } from "./ToolSteps.tsx";

export const ADMIN_STEPS = new Set([
  "admin_list",
  "admin_rename",
  "admin_delete",
  "admin_create",
  "admin_update_project",
]);

const ACTIONS: Record<string, { label: string; Icon: typeof ListIcon }> = {
  admin_list: { label: "List", Icon: ListIcon },
  admin_rename: { label: "Rename", Icon: PencilIcon },
  admin_delete: { label: "Delete", Icon: Trash2Icon },
  admin_create: { label: "Create", Icon: PlusIcon },
  admin_update_project: { label: "Update project", Icon: SettingsIcon },
};

export function AdminCard({ step }: { step: ToolStep }) {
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
  const Icon = failed ? CircleAlertIcon : action.Icon;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-sm",
        failed && "text-destructive",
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
            {step.result.output.text}
          </span>
        )}
      </span>
    </div>
  );
}
