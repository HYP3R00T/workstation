// Which scope a settings page edits, as a small chip in its header (information-architecture.md): this browser, the
// machine, a project or a conversation. The words stay because no common icon names a scope.
import { cn } from "cn";
import {
  FolderIcon,
  type LucideIcon,
  MessageSquareIcon,
  MonitorIcon,
  ServerIcon,
} from "lucide-react";

export type Scope = "client" | "machine" | "project" | "conversation";

const SCOPES: Record<Scope, { icon: LucideIcon; label: string; hint: string }> =
  {
    client: {
      icon: MonitorIcon,
      label: "This browser",
      hint: "Kept in this browser only",
    },
    machine: {
      icon: ServerIcon,
      label: "Machine",
      hint: "Defaults for every conversation on this machine",
    },
    project: {
      icon: FolderIcon,
      label: "Project",
      hint: "This project's conversations; over the machine's defaults",
    },
    conversation: {
      icon: MessageSquareIcon,
      label: "Conversation",
      hint: "This conversation only; over its project's and the machine's",
    },
  };

export function ScopeChip({
  scope,
  className,
}: {
  scope: Scope;
  className?: string;
}) {
  const { icon: Icon, label, hint } = SCOPES[scope];
  return (
    <span
      title={hint}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md bg-muted px-2 text-xs text-foreground/80",
        className,
      )}
    >
      <Icon className="size-3.5" />
      {label}
    </span>
  );
}
