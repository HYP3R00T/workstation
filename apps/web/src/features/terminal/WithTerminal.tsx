// The main area with the terminal panel under it while it is open; the split is resizable and remembered.
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workstation/ui";
import type { ReactNode } from "react";
import { useDefaultLayout } from "react-resizable-panels";
import { useTerminalOpen } from "./panel.ts";
import { TerminalPanel } from "./TerminalPanel.tsx";

export function WithTerminal({
  cwd,
  children,
}: {
  cwd: string | undefined;
  children: ReactNode;
}) {
  const open = useTerminalOpen();
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "workstation.terminal.v1",
    storage: localStorage,
  });
  return (
    <ResizablePanelGroup
      orientation="vertical"
      className="min-h-0 flex-1"
      defaultLayout={defaultLayout ?? { work: 70, terminal: 30 }}
      onLayoutChanged={onLayoutChanged}
    >
      <ResizablePanel id="work" minSize="160px">
        <div className="flex h-full min-h-0 flex-col">{children}</div>
      </ResizablePanel>
      {open ? (
        <>
          <ResizableHandle className="h-px bg-border/50" />
          <ResizablePanel id="terminal" minSize="96px" maxSize="85%">
            <TerminalPanel cwd={cwd} />
          </ResizablePanel>
        </>
      ) : null}
    </ResizablePanelGroup>
  );
}
