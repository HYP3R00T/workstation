import type { PreferenceTab } from "@workstation/protocol/settings";
import { createContext, useContext } from "react";

export type SidebarId = "primary" | "secondary" | "right";

/** The primary sidebar's items, like VS Code's activity bar: each shows its content in the secondary sidebar. */
export type Activity =
  | "home"
  | "conversations"
  | "inbox"
  | "studios"
  | "schedules"
  | "activity"
  | "usage"
  | "gallery"
  | "preferences";

export type Shell = {
  /** The secondary sidebar and the page take turns in the main area, and the right sidebar is a drawer. */
  narrow: boolean;
  /** For the primary sidebar: expanded rather than a rail (or, on a phone, its drawer is open). */
  isOpen(sidebar: SidebarId): boolean;
  /** The secondary sidebar has something to show for the main area's view. */
  hasSecondary: boolean;
  toggle(sidebar: SidebarId): void;
  close(sidebar: SidebarId): void;
  /** Gives the right sidebar about half the window while something in it needs the room, and takes it back. */
  widen(wide: boolean): void;
  /** The primary sidebar's selected item. */
  activity: Activity;
  /** Goes to an area and shows its list beside it; on a narrow window, its page alone. */
  selectActivity(activity: Activity): void;
  /** As the rail does: goes to an area, or hides and shows its list when it is already the one on screen. */
  toggleActivity(activity: Activity): void;
  /** The primary sidebar's width when expanded, in px. */
  primaryWidth: number;
  /** Set it while dragging; `done` saves it for this device. */
  resizePrimary(width: number, done: boolean): void;
  /** The Preferences category shown in the main area, or undefined when the main area shows the conversation. */
  preferencesTab: PreferenceTab | undefined;
  openPreferences(tab?: PreferenceTab): void;
  closePreferences(): void;
  /** The panel beside the conversation (agents, outputs, context): split into the main area, off by default. */
  panelOpen: boolean;
  togglePanel(open?: boolean): void;
  /** Whether the main area shows an open conversation: the panel and the setup sidebar belong to it, and hide elsewhere. */
  conversationPanes: boolean;
  /** Focus mode: every sidebar and the panel hidden, the main area alone. */
  focus: boolean;
  /** Enter focus mode, or leave it and bring back the panes that were open before. */
  toggleFocus(): void;
};

export const ShellContext = createContext<Shell | undefined>(undefined);

export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (shell === undefined) {
    throw new Error("useShell needs a <ShellLayout> around it.");
  }
  return shell;
}
