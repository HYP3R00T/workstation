// Which scope a settings page edits, shown as a secondary Badge with the icon and label in its header: this browser, the
// machine, a project or a conversation. The words stay because no common icon names a scope.
import {
  FolderIcon,
  type LucideIcon,
  MessageSquareIcon,
  MonitorIcon,
  ServerIcon,
} from "lucide-react";
import { HERE } from "@/lib/here.ts";

type Scope = "client" | "machine" | "project" | "conversation";

export const SCOPES: Record<Scope, { icon: LucideIcon; label: string }> = {
  client: {
    icon: MonitorIcon,
    label: HERE,
  },
  machine: {
    icon: ServerIcon,
    label: "Machine",
  },
  project: {
    icon: FolderIcon,
    label: "Project",
  },
  conversation: {
    icon: MessageSquareIcon,
    label: "Conversation",
  },
};
