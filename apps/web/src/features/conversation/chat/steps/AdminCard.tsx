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
import { useShell } from "@/state/window/shell.ts";
import type { ToolStep } from "./ToolSteps.tsx";

const ACTIONS: Record<string, { label: string; Icon: typeof ListIcon }> = {
  admin_list: { label: "List", Icon: ListIcon },
  admin_organize: { label: "Organize", Icon: SettingsIcon },
  admin_settings: { label: "Inspect settings", Icon: ListIcon },
  admin_tasks: { label: "Tasks and parked ideas", Icon: ListIcon },
  // By the names they had until 2026-12-25.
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

/** The action of a tool that has several, by the name each had as a tool, which older conversations still hold. */
const NOW: Record<string, string> = {
  create: "admin_create",
  rename: "admin_rename",
  update: "admin_update_project",
  delete: "admin_delete",
  set: "admin_set_setting",
};

type Called = { kind?: unknown; action?: unknown };

function argsOf(step: Pick<ToolStep, "arguments">): Called {
  try {
    return (JSON.parse(step.arguments?.text ?? "{}") ?? {}) as Called;
  } catch {
    return {};
  }
}

/** What a step did, by the name that had as a tool of its own. */
function nameOf(step: Pick<ToolStep, "name" | "arguments">): string {
  const { action } = argsOf(step);
  if (step.name === "admin_self")
    return action === "update" ? "admin_update_coordinator" : step.name;
  return step.name === "admin_organize" || step.name === "admin_settings"
    ? (NOW[String(action)] ?? step.name)
    : step.name;
}

/** Whether a step is drawn as a card: the others show as ordinary steps. */
export const isAdminStep = (
  step: Pick<ToolStep, "name" | "arguments">,
): boolean => Object.hasOwn(ACTIONS, nameOf(step));

export function AdminCard({ step }: { step: ToolStep }) {
  const shell = useShell();
  const running = step.running === true;
  const failed = step.result?.isError === true;
  const args = argsOf(step);
  const kind = typeof args.kind === "string" ? args.kind : "";
  const name = nameOf(step);
  const action = ACTIONS[name] ?? { label: name, Icon: SettingsIcon };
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
              !failed && name === "admin_delete"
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
