// A thread's toolbox, beside it (the right panel, or inside its pane in a split): a toolbox, not a dashboard. "Open" lists what sits beside the work (its files,
// git, a terminal, its processes, its sub-agents, its setup), each row saying what is inside before you
// click; a row opens its view in the same panel, with a way back. "Start" makes a side chat or a fork in one click.

import type { UsageSummary } from "@workstation/protocol";
import { IconButton, PanelHeader } from "@workstation/ui";
import {
  ActivityIcon,
  BotIcon,
  FolderIcon,
  GitBranchIcon,
  GitForkIcon,
  GlobeIcon,
  MessagesSquareIcon,
  ShapesIcon,
  SlidersHorizontalIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react";
import { useContext, useEffect, useRef } from "react";
import { ArtifactPanel } from "@/features/artifacts/ArtifactPanel.tsx";
import {
  pickArtifact,
  useArtifactsOf,
} from "@/features/artifacts/artifacts.ts";
import { PagePanel } from "@/features/browser/PagePanel.tsx";
import {
  ActivityPanel,
  type ActivitySource,
} from "@/features/chat/ActivityPanel.tsx";
import { FileViewer } from "@/features/files/viewer.tsx";
import { SetupPanel, type SetupTarget } from "@/features/setup/SetupPanel.tsx";
import { toggleTerminal, useTerminalOpen } from "@/features/terminal/panel.ts";
import { UsesPanel } from "@/features/uses/UsesPanel.tsx";
import { useChangedFiles } from "@/state/changes.ts";
import { useShell } from "@/state/shell.ts";
import { PaneContext, type ToolboxView, useToolbox } from "@/state/toolbox.ts";
import { closeFile, useViewedFile } from "@/state/viewed-file.ts";
import { placeOf } from "@/state/workspace.ts";
import { AgentsTab } from "./AgentsTab.tsx";
import { CoordinatorPanel } from "./CoordinatorPanel.tsx";
import { FilesTab } from "./FilesTab.tsx";
import { GitView, useRepository } from "./GitView.tsx";
import { filesOf } from "./sources.ts";
import { StartCard, Tool } from "./toolbox-parts.tsx";

type View = ToolboxView;

export function Toolbox({
  conversation,
  setup,
  usage,
  onSideChat,
  onFork,
}: {
  conversation: ActivitySource;
  setup: SetupTarget;
  usage: UsageSummary | undefined;
  onSideChat: (() => void) | undefined;
  onFork: (() => void) | undefined;
}) {
  const { conversationId, workspace, items } = conversation;
  const shell = useShell();
  const toolbox = useToolbox();
  const split = useContext(PaneContext) !== undefined;
  const view = toolbox.view;
  const setView = toolbox.setView;
  const viewed = useViewedFile();
  const file =
    viewed !== undefined && viewed.conversationId === conversationId
      ? viewed
      : undefined;
  const artifacts = useArtifactsOf(conversationId);
  const terminalOpen = useTerminalOpen();
  const place = placeOf(workspace, conversationId);
  const project = place.project;
  const repository = useRepository(project?.id);
  // A new thread starts on the toolbox. Opening the toolbox itself keeps the view it was opened at.
  const shown = useRef(conversationId);
  useEffect(() => {
    if (shown.current === conversationId) return;
    shown.current = conversationId;
    setView(undefined);
  }, [conversationId, setView]);
  const files = filesOf(items, useChangedFiles(conversationId, items.length));
  const workers =
    workspace?.conversations.filter(
      (item) =>
        item.workerOf === conversationId || item.delegatedBy === conversationId,
    ) ?? [];
  const running = workers.filter((item) => item.busy).length;
  const tasks =
    workspace?.tasks?.filter((task) => task.conversationId === conversationId)
      .length ?? 0;
  const close = (
    <IconButton label="Close the toolbox" onClick={() => toolbox.toggle(false)}>
      <XIcon />
    </IconButton>
  );
  if (view === "activity")
    return (
      <ActivityPanel
        key={conversationId}
        conversation={conversation}
        covers={split || shell.narrow}
        onClose={() => {
          toolbox.toggle(false);
          setView(undefined);
        }}
      />
    );
  if (view === "uses" && conversationId !== undefined)
    return (
      <UsesPanel
        key={conversationId}
        conversationId={conversationId}
        workspace={workspace}
        onClose={() => {
          toolbox.toggle(false);
          setView(undefined);
        }}
      />
    );
  if (view === "artifact" && conversationId !== undefined)
    return (
      <ArtifactPanel
        key={conversationId}
        conversationId={conversationId}
        inProject={project !== undefined}
      />
    );
  if (place.conversation?.coordinatorOf !== undefined && project !== undefined)
    return (
      <CoordinatorPanel
        workspace={workspace}
        project={project}
        repository={repository}
        conversationId={place.conversation.id}
        close={close}
      />
    );
  if (view !== undefined && conversationId !== undefined)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <PanelHeader
          title={TITLES[view]}
          onBack={() => setView(undefined)}
          backLabel="Back to the toolbox"
          actions={close}
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {view === "files" && file !== undefined ? (
            <FileViewer
              conversationId={conversationId}
              path={file.path}
              onBack={closeFile}
            />
          ) : view === "files" ? (
            <FilesTab conversationId={conversationId} files={files} />
          ) : view === "git" ? (
            <GitView repository={repository} conversationId={conversationId} />
          ) : view === "page" ? (
            <PagePanel key={conversationId} conversationId={conversationId} />
          ) : view === "agents" ? (
            <AgentsTab
              key={conversationId}
              conversationId={conversationId}
              workspace={workspace}
              onFocus={() => {}}
            />
          ) : (
            <div className="-mx-3">
              <SetupPanel target={setup} workspace={workspace} usage={usage} />
            </div>
          )}
        </div>
      </div>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader title="Open" actions={close} />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <ul className="flex flex-col">
          <Tool
            icon={<FolderIcon />}
            title="Files"
            fact={[
              files.changed.length + files.read.length === 0
                ? "none yet"
                : undefined,
              files.changed.length === 0
                ? undefined
                : `${files.changed.length} changed`,
              files.read.length === 0 ? undefined : `${files.read.length} read`,
            ]}
            onClick={() => setView("files")}
          />
          {repository === undefined ? null : (
            <Tool
              icon={<GitBranchIcon />}
              title="Git"
              fact={[
                repository.branch ?? "detached",
                repository.ahead === 0
                  ? undefined
                  : `${repository.ahead} ahead`,
                repository.changes === 0
                  ? "clean"
                  : `${repository.changes} changed`,
              ]}
              onClick={() => setView("git")}
            />
          )}
          <Tool
            icon={<GlobeIcon />}
            title="Browser"
            fact={["the page the agent uses"]}
            onClick={() => setView("page")}
          />
          {artifacts.length === 0 || conversationId === undefined ? null : (
            <Tool
              icon={<ShapesIcon />}
              title="Artifacts"
              fact={[
                artifacts.length === 1
                  ? artifacts[0]?.title
                  : `${artifacts.length} in this thread`,
              ]}
              onClick={() => {
                pickArtifact(conversationId, undefined);
                setView("artifact");
              }}
            />
          )}
          <Tool
            icon={<SquareTerminalIcon />}
            title="Terminal"
            fact={[
              terminalOpen ? "open below" : (project?.folders[0] ?? "home"),
            ]}
            active={terminalOpen}
            onClick={() => toggleTerminal()}
          />
          <Tool
            icon={<ActivityIcon />}
            title="Processes"
            fact={[tasks === 0 ? "none running" : `${tasks} in this thread`]}
            onClick={() => shell.selectActivity("activity")}
          />
          <Tool
            icon={<BotIcon />}
            title="Sub-agents"
            fact={[
              workers.length === 0
                ? "none yet"
                : running > 0
                  ? `${running} running`
                  : `${workers.length} done`,
            ]}
            onClick={() => setView("agents")}
          />
          <Tool
            icon={<SlidersHorizontalIcon />}
            title="Setup"
            fact={["context and instructions"]}
            onClick={() => setView("setup")}
          />
        </ul>
        {onSideChat === undefined && onFork === undefined ? null : (
          <>
            <h2 className="px-1 pt-4 pb-2 text-xs font-medium text-muted-foreground">
              Start
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {onSideChat === undefined ? null : (
                <StartCard
                  icon={<MessagesSquareIcon />}
                  title="Side chat"
                  fact="Throwaway, same files"
                  onClick={onSideChat}
                />
              )}
              {onFork === undefined ? null : (
                <StartCard
                  icon={<GitForkIcon />}
                  title="Fork"
                  fact="Copy to a new thread"
                  onClick={onFork}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const TITLES: Record<View, string> = {
  files: "Files",
  git: "Git",
  page: "Browser",
  artifact: "Artifacts",
  agents: "Sub-agents",
  setup: "Setup",
  uses: "Can use",
  activity: "Activity",
};
