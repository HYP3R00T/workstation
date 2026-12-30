// The right side's first page: what goes on around the conversation, what was made here, and what can be opened beside it.
import type { ConversationInfo } from "@workstation/protocol";
import {
  FolderIcon,
  GitBranchIcon,
  GlobeIcon,
  MessageCircleIcon,
  PlayIcon,
  PlugIcon,
  ShapesIcon,
  SlidersHorizontalIcon,
  SquarePenIcon,
  SquareTerminalIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  pickArtifact,
  useArtifacts,
} from "@/features/apps/artifacts/artifacts.ts";
import {
  looseShells,
  nameOf,
  openTerminal,
  runInTerminal,
  showTerminal,
  useShells,
} from "@/features/apps/terminal/terminals.ts";
import { RunStateDot } from "@/features/conversation/conversation-list/RunStateMark.tsx";
import { useRepository } from "@/features/conversation/panel/GitView.tsx";
import { ago } from "@/lib/ago.ts";
import { useNow } from "@/lib/use-now.ts";
import {
  elapsed,
  markState,
  useUnreadSet,
} from "@/state/conversations/run-state.ts";
import type { Space, Tool } from "@/state/window/tab-moves.ts";
import {
  openBeside,
  openConversation,
  openHere,
  startDraftHere,
  useTabs,
} from "@/state/window/tabs.ts";
import { talksIn } from "@/state/workspace/spaces.ts";
import { terminalFolder } from "./conversation-parts.tsx";
import type { Conversation } from "./talk.ts";
import { titleOf } from "./talk-title.ts";

/** How many finished things of each kind it names. */
const MOST = 8;

export function Overview({
  conversation,
  spaceKey,
  space,
}: {
  /** The one at the left. */
  conversation: Conversation;
  spaceKey: string;
  space: Space;
}) {
  const { workspace, selected } = conversation;
  const unread = useUnreadSet();
  const now = useNow(10_000);
  const artifacts = useArtifacts() ?? [];
  const { spaces } = useTabs();
  const loose = looseShells(useShells(), spaces);
  const project = workspace?.projects.find((item) => item.id === spaceKey);
  const repository = useRepository(project?.id);
  if (workspace === undefined) return null;
  const talks = talksIn(workspace, spaceKey);
  const stateOf = (item: ConversationInfo) =>
    markState(workspace, item, unread);
  // Beside a studio there is no list of the project's conversations, so they are all here.
  const inStudio = space.studio !== undefined;
  const shown = talks
    .filter((item) =>
      inStudio
        ? true
        : item.id !== selected &&
          ["working", "waiting", "queued", "parked"].includes(
            stateOf(item).kind,
          ),
    )
    .sort((a, b) =>
      a.id === space.lead
        ? -1
        : b.id === space.lead
          ? 1
          : b.updatedAt - a.updatedAt,
    )
    .slice(0, inStudio ? 20 : MOST);
  const made = artifacts
    .filter((item) => talks.some(({ id }) => id === item.conversationId))
    .slice(0, MOST);
  const open = (tool: Tool) =>
    openBeside({ type: tool, of: selected }, selected);
  const cwd = terminalFolder(workspace, selected) ?? project?.folders[0];
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto px-3 pt-2 pb-6">
      {shown.length === 0 ? null : (
        <Group title={inStudio ? "Conversations" : "Working now"}>
          {shown.map((item) => {
            const state = stateOf(item);
            return (
              <Line
                key={item.id}
                icon={<MessageCircleIcon />}
                mark={<RunStateDot state={state} />}
                title={titleOf(workspace, item)}
                fact={
                  state.kind === "working" && state.since !== undefined
                    ? elapsed(now - state.since)
                    : ago(item.updatedAt, now)
                }
                onClick={() => openConversation(item.id)}
              />
            );
          })}
        </Group>
      )}
      {made.length === 0 ? null : (
        <Group title="Made here">
          {made.map((item) => {
            const from = talks.find(({ id }) => id === item.conversationId);
            return (
              <Line
                key={item.id}
                icon={<ShapesIcon />}
                title={item.title}
                fact={
                  from === undefined || from.id === selected
                    ? undefined
                    : titleOf(workspace, from)
                }
                onClick={() => {
                  pickArtifact(item.conversationId, { id: item.id });
                  openBeside(
                    { type: "artifact", of: item.conversationId },
                    item.conversationId,
                  );
                }}
              />
            );
          })}
        </Group>
      )}
      <Group title="Open">
        <Line
          icon={<SquarePenIcon />}
          title="New conversation"
          onClick={startDraftHere}
        />
        {selected === undefined ? null : (
          <>
            <Line
              icon={<FolderIcon />}
              title="Files"
              onClick={() => open("files")}
            />
            {repository === undefined ? null : (
              <Line
                icon={<GitBranchIcon />}
                title="Git"
                fact={
                  repository.changes === 0
                    ? repository.branch
                    : `${repository.changes} changed`
                }
                onClick={() => open("git")}
              />
            )}
          </>
        )}
        <Line
          icon={<SquareTerminalIcon />}
          title="Terminal"
          onClick={() => void openTerminal(cwd)}
        />
        {loose.map((shell) => (
          <Line
            key={shell.id}
            icon={<SquareTerminalIcon />}
            title={nameOf(shell)}
            fact="running"
            onClick={() => showTerminal(shell)}
          />
        ))}
        {(project?.commands ?? []).map(({ name, command }) => (
          <Line
            key={name}
            icon={<PlayIcon />}
            title={name}
            onClick={() =>
              runInTerminal({ command, title: name, cwd: project?.folders[0] })
            }
          />
        ))}
        {selected === undefined ? null : (
          <>
            <Line
              icon={<GlobeIcon />}
              title="Browser"
              onClick={() => open("page")}
            />
            <Line
              icon={<PlugIcon />}
              title="Can use"
              onClick={() => open("uses")}
            />
            <Line
              icon={<SlidersHorizontalIcon />}
              title="Context"
              onClick={() => open("setup")}
            />
            <Line
              icon={<MessageCircleIcon />}
              title="Side chat"
              onClick={() =>
                void conversation.fork("side").then((result) => {
                  if ("id" in result) openHere(result.id);
                })
              }
            />
          </>
        )}
      </Group>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Line({
  icon,
  title,
  fact,
  mark,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  fact?: string | undefined;
  /** Its state, at the right end. */
  mark?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {fact === undefined ? null : (
        <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground tabular-nums">
          {fact}
        </span>
      )}
      {mark}
    </button>
  );
}
