// Which scope a settings page edits, shown as a secondary Badge with the icon and label in its header (information-architecture.md): this browser, the
// machine, a project or a conversation. The words stay because no common icon names a scope.
import {
  FolderIcon,
  type LucideIcon,
  MessageSquareIcon,
  MonitorIcon,
  ServerIcon,
} from "lucide-react";

export type Scope = "client" | "machine" | "project" | "conversation";

export const SCOPES: Record<
  Scope,
  { icon: LucideIcon; label: string; hint: string }
> = {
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
