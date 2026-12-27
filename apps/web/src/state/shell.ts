import type { PreferenceTab } from "@workstation/protocol/settings";
import { createContext, useContext } from "react";
import type { Page } from "./tab-moves.ts";

/** What the tab in view shows: a page, or a project's or Athena's conversations. */
export type Activity = Page | "conversations";

export type Shell = {
  /** One thing at a time has room: the list, the chat or what is beside it. */
  narrow: boolean;
  activity: Activity;
  /** Goes to a page. */
  selectActivity(page: Page): void;
  /** The list at the left: the projects beside a conversation, or the parts of a page that has some. */
  list: { shows: boolean; toggle: (next?: boolean) => void };
  /** The Preferences category shown, or undefined when another page or a conversation is in view. */
  preferencesTab: PreferenceTab | undefined;
  openPreferences(tab?: PreferenceTab): void;
  closePreferences(): void;
  /** Focus mode: the conversation alone, without the rail, the tabs, the list and the right side. */
  focus: boolean;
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
