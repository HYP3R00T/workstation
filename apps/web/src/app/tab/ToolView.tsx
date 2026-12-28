// What stands beside a conversation besides other conversations: its files, the steps of an answer, an artifact and so on.
import { ArtifactPanel } from "@/features/apps/artifacts/ArtifactPanel.tsx";
import { PagePanel } from "@/features/apps/browser/PagePanel.tsx";
import { ActivityPanel } from "@/features/conversation/chat/steps/ActivityPanel.tsx";
import { ContextPanel } from "@/features/conversation/context/ContextPanel.tsx";
import { FileExplorer } from "@/features/conversation/files/FileExplorer.tsx";
import { FileViewer } from "@/features/conversation/files/viewer.tsx";
import { AgentsTab } from "@/features/conversation/panel/AgentsTab.tsx";
import { FilesTab } from "@/features/conversation/panel/FilesTab.tsx";
import { filesOf } from "@/features/conversation/panel/files-read.ts";
import {
  GitView,
  useRepository,
} from "@/features/conversation/panel/GitView.tsx";
import { CanUsePanel } from "@/features/settings/connections/CanUsePanel.tsx";
import { useChangedFiles } from "@/state/conversations/changes.ts";
import { useTools } from "@/state/window/side-tools.ts";
import type { Tool } from "@/state/window/tab-moves.ts";
import { closeFile, useViewedFile } from "@/state/window/viewed-file.ts";
import { placeOf } from "@/state/workspace/workspace.ts";
import type { Conversation } from "./talk.ts";

export function ToolView({
  tool,
  conversation,
  covers,
}: {
  tool: Tool;
  /** The conversation it belongs to. */
  conversation: Conversation;
  /** It takes the place of the chat. */
  covers: boolean;
}) {
  const { conversationId: id, workspace } = conversation;
  const tools = useTools(id);
  const { project } = placeOf(workspace, id);
  if (id === undefined) return null;
  switch (tool) {
    case "activity":
      return (
        <ActivityPanel
          key={id}
          conversation={conversation}
          covers={covers}
          onClose={tools.close}
        />
      );
    case "uses":
      return <CanUsePanel key={id} conversationId={id} workspace={workspace} />;
    case "artifact":
      return (
        <ArtifactPanel
          key={id}
          conversationId={id}
          inProject={project !== undefined}
        />
      );
    case "setup":
      return (
        <div className="h-full overflow-y-auto">
          <ContextPanel
            target={{ kind: "conversation", id, busy: conversation.live.busy }}
            workspace={workspace}
            usage={conversation.live.usage}
          />
        </div>
      );
    case "page":
      return (
        <div className="h-full p-3">
          <PagePanel key={id} conversationId={id} />
        </div>
      );
    case "agents":
      return (
        <div className="h-full overflow-y-auto p-3">
          <AgentsTab
            key={id}
            conversationId={id}
            workspace={workspace}
            onFocus={() => {}}
          />
        </div>
      );
    case "git":
      return (
        <div className="h-full overflow-y-auto p-3">
          <Git id={id} projectId={project?.id} />
        </div>
      );
    case "files":
      return (
        <div className="h-full overflow-y-auto p-3">
          <Files
            key={id}
            conversation={conversation}
            folders={project?.folders ?? []}
          />
        </div>
      );
  }
}

function Git({ id, projectId }: { id: number; projectId: string | undefined }) {
  return <GitView repository={useRepository(projectId)} conversationId={id} />;
}

/** What the conversation changed and read, over all files of its project; or the one that was opened. */
function Files({
  conversation: { conversationId, items },
  folders,
}: {
  conversation: Conversation;
  folders: readonly string[];
}) {
  const viewed = useViewedFile();
  const files = filesOf(items, useChangedFiles(conversationId, items.length));
  if (conversationId === undefined) return null;
  if (viewed?.conversationId === conversationId)
    return (
      <FileViewer
        conversationId={conversationId}
        path={viewed.path}
        onBack={closeFile}
      />
    );
  return (
    <div className="flex flex-col gap-6">
      {folders.length > 0 &&
      files.changed.length + files.read.length === 0 ? null : (
        <FilesTab conversationId={conversationId} files={files} />
      )}
      <FileExplorer conversationId={conversationId} folders={folders} />
    </div>
  );
}
