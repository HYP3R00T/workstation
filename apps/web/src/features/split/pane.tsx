// One pane of the split view: a whole conversation, with its own toolbox beside it and its own close button. Whatever
// a conversation opens (its toolbox, a file, a sub-agent) opens in its own pane. Outside a split, the conversation's
// toolbox is the shell's right sidebar.
import {
  cn,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@workstation/ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from "react";
import { useShell } from "@/app/shell-context.ts";
import { createStore } from "@/lib/store.ts";

export type ToolboxView = "files" | "review" | "git" | "agents" | "setup";

export type ToolboxControls = {
  open: boolean;
  /** Shows or hides the toolbox; with `next`, sets it. */
  toggle: (next?: boolean) => void;
  /** The view open in the toolbox, or its list when undefined. */
  view: ToolboxView | undefined;
  setView: (view: ToolboxView | undefined) => void;
};

type PaneValue = {
  toolbox: ToolboxControls;
  /** Closes this pane. */
  close: () => void;
};

const PaneContext = createContext<PaneValue | undefined>(undefined);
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
            <div className="flex h-full min-w-0 flex-col">{children}</div>
          </ResizablePanel>
          {!open ? null : (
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
