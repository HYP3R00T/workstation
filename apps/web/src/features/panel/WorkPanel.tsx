// The panel beside the conversation, split into the main area: one scrolling space with three sections, the context
// at the top, then the files the conversation wrote, then its agents and tasks. Hidden by default; the status bar and
// "Show or hide the panel" open it. A file or a subagent's transcript, when opened, takes the whole panel with a back
// arrow. The design note is docs/discovery/scopes-and-settings.md, section 6.
import type { Item, Workspace } from "@workstation/protocol";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  IconButton,
  PanelHeader,
} from "@workstation/ui";
import { MessageSquareIcon, PanelRightOpenIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import {
  closeFile,
  FileViewer,
  useViewedFile,
} from "@/features/files/viewer.tsx";
import { AgentsTab } from "./AgentsTab.tsx";
import { OutputsTab } from "./OutputsTab.tsx";
import { SourcesTab } from "./SourcesTab.tsx";

type Section = "agents" | "outputs" | "sources";
const SECTION_EVENT = "workstation:panel-section";
const OPEN_KEY = "workstation.setup.sections";

/** Opens the panel's section `section` and scrolls to it; the caller opens the panel. */
export function showPanelTab(section: Section) {
  try {
    const stored = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as Record<
      string,
      boolean
    >;
    localStorage.setItem(
      OPEN_KEY,
      JSON.stringify({ ...stored, [`panel-${section}`]: true }),
    );
  } catch {
    // The section simply keeps the state it had.
  }
  window.dispatchEvent(new CustomEvent(SECTION_EVENT, { detail: section }));
}

export function WorkPanel({
  conversationId,
  workspace,
  items,
}: {
  conversationId: number | undefined;
  workspace: Workspace | undefined;
  items: readonly Item[];
}) {
  const shell = useShell();
  const viewed = useViewedFile();
  const body = useRef<HTMLDivElement>(null);
  // A subagent's transcript is open: it takes the panel.
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const listen = (event: Event) => {
      const section = (event as CustomEvent<Section>).detail;
      // After the sections have drawn their new open state.
      requestAnimationFrame(() =>
        body.current
          ?.querySelector(
            `[aria-label="${section[0]?.toUpperCase()}${section.slice(1)}"]`,
          )
          ?.scrollIntoView({ block: "start", behavior: "smooth" }),
      );
    };
    window.addEventListener(SECTION_EVENT, listen);
    return () => window.removeEventListener(SECTION_EVENT, listen);
  }, []);
  const file =
    viewed !== undefined &&
    conversationId !== undefined &&
    viewed.conversationId === conversationId
      ? viewed
      : undefined;
  return (
    <section
      id="work-panel"
      aria-label="Panel"
      className="flex h-full min-h-0 flex-col"
    >
      <PanelHeader
        className="border-b border-border/50"
        actions={
          <IconButton
            label="Close the panel"
            onClick={() => shell.togglePanel(false)}
          >
            <XIcon />
          </IconButton>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div ref={body} className="flex min-h-full flex-col px-3 pb-3">
          {conversationId === undefined ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageSquareIcon />
                </EmptyMedia>
                <EmptyTitle>No conversation open</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : file !== undefined ? (
            <FileViewer
              conversationId={conversationId}
              path={file.path}
              onBack={closeFile}
            />
          ) : (
            <>
              {/* The sections hide themselves while they have nothing, so the empty state shows when none is left. */}
              <div className="peer flex flex-col gap-6">
                <div className={focused ? "hidden" : "contents"}>
                  <OutputsTab conversationId={conversationId} items={items} />
                  <SourcesTab conversationId={conversationId} items={items} />
                </div>
                <AgentsTab
                  key={conversationId}
                  conversationId={conversationId}
                  workspace={workspace}
                  onFocus={setFocused}
                />
              </div>
              <Empty
                className={
                  focused ? "hidden" : "hidden peer-[:not(:has(section))]:flex"
                }
              >
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PanelRightOpenIcon />
                  </EmptyMedia>
                  <EmptyTitle>Nothing here yet</EmptyTitle>
                  <EmptyDescription>
                    Files this conversation writes or reads, and the agents it
                    starts, show here.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
