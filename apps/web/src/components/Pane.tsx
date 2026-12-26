// One pane of the split view: a whole conversation, with its own toolbox beside it and its own close button. Whatever
// a conversation opens (its toolbox, a file, a sub-agent) opens in its own pane. Outside a split, the conversation's
// toolbox is the shell's right sidebar.

import {
  cn,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workstation/ui";
import { type ReactNode, useMemo, useState } from "react";
import {
  PaneContext,
  type PaneValue,
  type ToolboxView,
} from "@/state/toolbox.ts";

export function Pane({
  toolbox,
  focused,
  onFocus,
  onClose,
  children,
}: {
  /** The conversation's toolbox, shown beside it while open. */
  toolbox: ReactNode;
  /** The pane last clicked or typed in: a thin line marks it. */
  focused: boolean;
  onFocus: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ToolboxView>();
  /** The steps of an answer are read in the pane's whole width: beside the chat, both would be too narrow. */
  const over = open && view === "activity";
  const value = useMemo<PaneValue>(
    () => ({
      toolbox: {
        open,
        toggle: (next = !open) => setOpen(next),
        view,
        setView,
      },
      close: onClose,
    }),
    [open, view, onClose],
  );
  return (
    <PaneContext.Provider value={value}>
      <section
        onFocusCapture={onFocus}
        onPointerDownCapture={onFocus}
        className={cn(
          "relative flex h-full min-w-0 flex-col",
          focused &&
            "after:pointer-events-none after:absolute after:inset-x-0 after:top-0 after:h-0.5 after:bg-primary/70",
        )}
      >
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1"
        >
          <ResizablePanel id="conversation" minSize="320px">
            <div className="relative h-full">
              <div className="flex h-full min-w-0 flex-col" inert={over}>
                {children}
              </div>
              {over ? (
                <div className="absolute inset-0 z-20 bg-sidebar">
                  {toolbox}
                </div>
              ) : null}
            </div>
          </ResizablePanel>
          {!open || over ? null : (
            <>
              <ResizableHandle className="w-px bg-border/50" />
              <ResizablePanel
                id="toolbox"
                minSize="240px"
                defaultSize="40%"
                maxSize="60%"
              >
                <div className="h-full bg-sidebar">{toolbox}</div>
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </section>
    </PaneContext.Provider>
  );
}
