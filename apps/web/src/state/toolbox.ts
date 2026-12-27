// The toolbox beside a conversation: whether it is open and on which view, for each side of a split.

import { createContext, useContext } from "react";
import { createStore } from "@/lib/store.ts";
import { useShell } from "./shell.ts";

export type ToolboxView =
  | "files"
  | "git"
  | "page"
  | "artifact"
  | "agents"
  | "setup"
  | "uses"
  | "activity";

type ToolboxControls = {
  open: boolean;
  /** Shows or hides the toolbox; with `next`, sets it. */
  toggle: (next?: boolean) => void;
  /** The view open in the toolbox, or its list when undefined. */
  view: ToolboxView | undefined;
  setView: (view: ToolboxView | undefined) => void;
};

export type PaneValue = {
  toolbox: ToolboxControls;
  /** Closes this pane; none where the chat is part of something else, such as a studio. */
  close?: () => void;
};

export const PaneContext = createContext<PaneValue | undefined>(undefined);

const shellView = createStore<ToolboxView | undefined>(undefined);

/** The toolbox of the conversation this is drawn in: its pane's, or the right sidebar's outside a split. */
export function useToolbox(): ToolboxControls {
  const pane = useContext(PaneContext);
  const shell = useShell();
  const view = shellView.use();
  if (pane !== undefined) return pane.toolbox;
  const open = shell.isOpen("right");
  return {
    open,
    toggle: (next = !open) => {
      if (next !== shell.isOpen("right")) shell.toggle("right");
    },
    view,
    setView: shellView.set,
  };
}

/** Opens the toolbox of the conversation this is drawn in, at `view`. */
export function useOpenToolbox(): (view: ToolboxView) => void {
  const toolbox = useToolbox();
  return (view) => {
    toolbox.setView(view);
    toolbox.toggle(true);
  };
}

/** Closes the pane this is drawn in; undefined outside a split. */
export function usePaneClose(): (() => void) | undefined {
  return useContext(PaneContext)?.close;
}
