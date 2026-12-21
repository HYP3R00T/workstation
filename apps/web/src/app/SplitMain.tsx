// The main area split in two when the panel is open: the conversation on the left, the panel on the right, with a
// handle between them to resize. Each device remembers the sizes. On a narrow window the panel opens as a drawer.

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@workstation/ui";
import type { ReactNode } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import { useShell } from "./shell.tsx";

export function SplitMain({
  children,
  panel,
  hidden = false,
  open: openOverride,
  onOpenChange,
}: {
  /** Whether the panel shows, when not the shell's own panel switch (a studio's chat). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  panel: ReactNode;
  /** There is nothing for the panel to show yet (a new conversation): it stays shut, whatever the owner chose. */
  hidden?: boolean;
}) {
  const shell = useShell();
  const open = openOverride ?? shell.panelOpen;
  const setOpen = onOpenChange ?? ((next: boolean) => shell.togglePanel(next));
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "workstation.split.v1",
    storage: localStorage,
  });
  if (shell.narrow)
    return (
      <>
        {children}
        <Sheet open={open && !hidden} onOpenChange={setOpen}>
          <SheetContent
            side="right"
            showCloseButton={false}
            className="w-[min(92vw,420px)] gap-0 p-0"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>Panel</SheetTitle>
              <SheetDescription>
                The conversation's agents, outputs and context.
              </SheetDescription>
            </SheetHeader>
            {panel}
          </SheetContent>
        </Sheet>
      </>
    );
  if (!open || hidden) return children;
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="min-h-0 flex-1"
      defaultLayout={defaultLayout ?? { conversation: 62, panel: 38 }}
      onLayoutChanged={onLayoutChanged}
    >
      <ResizablePanel id="conversation" minSize="320px">
        <div className="flex h-full min-w-0 flex-col">{children}</div>
      </ResizablePanel>
      <ResizableHandle className="w-1.5 bg-transparent" />
      <ResizablePanel id="panel" minSize="280px" maxSize="60%">
        <div className="h-full bg-muted/40">{panel}</div>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
