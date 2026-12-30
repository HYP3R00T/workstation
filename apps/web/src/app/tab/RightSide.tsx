// The right side of a tab: a strip of what is open there, first the overview, and the one in view under it. On a narrow
// window and beside a studio it takes the place of the chat, with a way back to it.
import type { Workspace } from "@workstation/protocol";
import {
  cn,
  ErrorBoundary,
  IconButton,
  PageStartProvider,
  StatusIcon,
} from "@workstation/ui";
import {
  ActivityIcon,
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  BotIcon,
  FolderIcon,
  GitBranchIcon,
  GlobeIcon,
  LayoutListIcon,
  type LucideIcon,
  MessageSquareIcon,
  PanelRightCloseIcon,
  PlugIcon,
  ShapesIcon,
  SlidersHorizontalIcon,
  SquarePenIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import {
  useArtifacts,
  usePicked,
} from "@/features/apps/artifacts/artifacts.ts";
import { TerminalView } from "@/features/apps/terminal/TerminalView.tsx";
import {
  closeTerminal,
  terminalEnded,
} from "@/features/apps/terminal/terminals.ts";
import { nameOf as fileName } from "@/lib/file-kinds.ts";
import {
  markState,
  statusOf,
  useUnreadSet,
} from "@/state/conversations/run-state.ts";
import {
  drop,
  type Item,
  itemOn,
  keyOf,
  type Space,
  showTalk,
  swap,
  type Tool,
} from "@/state/window/tab-moves.ts";
import { changeSpace } from "@/state/window/tabs.ts";
import { usedSide } from "@/state/window/used-side.ts";
import { useViewedFile } from "@/state/window/viewed-file.ts";
import { useReadInbox } from "@/state/workspace/inbox.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import { ModelQuickPicks } from "./conversation-parts.tsx";
import { Overview } from "./Overview.tsx";
import { TalkView } from "./TalkView.tsx";
import { ToolView } from "./ToolView.tsx";
import { type Conversation, useTalk } from "./talk.ts";
import { titleOf } from "./talk-title.ts";

const OUTBOX = "workstation.outbox.side";

const TOOLS: Record<Tool, { name: string; icon: LucideIcon }> = {
  activity: { name: "Steps", icon: ActivityIcon },
  agents: { name: "Agents", icon: BotIcon },
  artifact: { name: "Artifacts", icon: ShapesIcon },
  files: { name: "Files", icon: FolderIcon },
  git: { name: "Git", icon: GitBranchIcon },
  page: { name: "Browser", icon: GlobeIcon },
  setup: { name: "Context", icon: SlidersHorizontalIcon },
  uses: { name: "Can use", icon: PlugIcon },
};

export function RightSide({
  conversation,
  spaceKey,
  space,
  covers,
}: {
  /** The one at the left; none beside a page, which has only terminals. */
  conversation: Conversation | undefined;
  spaceKey: string;
  space: Space;
  /** It takes the place of the chat. */
  covers: boolean;
}) {
  const item = itemOn(space);
  const hide = () => changeSpace(spaceKey, (now) => ({ ...now, right: false }));
  return (
    <section
      aria-label="Beside the conversation"
      data-side="right"
      onFocusCapture={() => usedSide.set("right")}
      onPointerDownCapture={() => usedSide.set("right")}
      className="flex h-full min-h-0 min-w-0 flex-col"
    >
      <div className="flex h-11.5 shrink-0 items-center gap-1 px-2">
        {covers ? (
          <IconButton label="Back to the chat" side="bottom" onClick={hide}>
            <ArrowLeftIcon />
          </IconButton>
        ) : null}
        {conversation === undefined ? null : (
          <IconButton
            label="Overview"
            side="bottom"
            aria-pressed={item === undefined}
            className={item === undefined ? "bg-foreground/8" : undefined}
            onClick={() =>
              changeSpace(spaceKey, (now) => ({ ...now, on: undefined }))
            }
          >
            <LayoutListIcon />
          </IconButton>
        )}
        <div
          role="tablist"
          aria-label="Open beside the conversation"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
        >
          {space.items.map((one) => (
            <StripItem
              key={keyOf(one)}
              item={one}
              workspace={conversation?.workspace}
              selected={one === item}
              onOpen={() =>
                changeSpace(spaceKey, (now) =>
                  now.studio !== undefined &&
                  (one.type === "conversation" || one.type === "new")
                    ? showTalk(now, one)
                    : { ...now, on: keyOf(one) },
                )
              }
              onClose={() => {
                if (one.type === "terminal") return closeTerminal(one.shell);
                // A side chat is a throwaway: closing it archives it.
                if (one.type === "conversation") {
                  const side = conversation?.workspace?.conversations.some(
                    ({ id, sideOf }) => id === one.of && sideOf !== undefined,
                  );
                  if (side === true)
                    void workspaceApi.updateConversation(one.of, {
                      archived: true,
                    });
                }
                changeSpace(spaceKey, (now) => {
                  const next = drop(now, keyOf(one));
                  // Over the chat, the last one closed gives it back.
                  return covers && next.items.length === 0
                    ? { ...next, right: false }
                    : next;
                });
              }}
            />
          ))}
        </div>
        {covers ? null : (
          <IconButton label="Close the right side" side="bottom" onClick={hide}>
            <PanelRightCloseIcon />
          </IconButton>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <PageStartProvider value={null}>
          <ErrorBoundary
            where="sidebar"
            key={item === undefined ? "" : keyOf(item)}
          >
            <Shown
              item={item}
              conversation={conversation}
              spaceKey={spaceKey}
              space={space}
              covers={covers}
            />
          </ErrorBoundary>
        </PageStartProvider>
      </div>
    </section>
  );
}

function Shown({
  item,
  conversation,
  spaceKey,
  space,
  covers,
}: {
  item: Item | undefined;
  conversation: Conversation | undefined;
  spaceKey: string;
  space: Space;
  covers: boolean;
}) {
  if (item === undefined)
    return conversation === undefined ? null : (
      <Overview conversation={conversation} spaceKey={spaceKey} space={space} />
    );
  if (item.type === "terminal")
    return (
      <div className="h-full px-3 pb-2">
        <TerminalView
          id={item.shell}
          shown
          onExit={(code) => terminalEnded(item.shell, code)}
        />
      </div>
    );
  // The same conversation keeps its stream from one of its things to the next.
  const of = "of" in item ? item.of : undefined;
  if (
    conversation !== undefined &&
    item.type !== "conversation" &&
    item.type !== "new" &&
    (of === undefined || of === conversation.selected)
  )
    return (
      <ToolView tool={item.type} conversation={conversation} covers={covers} />
    );
  return (
    <Other key={of ?? "new"} item={item} spaceKey={spaceKey} covers={covers} />
  );
}

/** Another conversation than the one at the left, or something of it, on a stream of its own. */
function Other({
  item,
  spaceKey,
  covers,
}: {
  item: Exclude<Item, { type: "terminal" }>;
  spaceKey: string;
  covers: boolean;
}) {
  const of = "of" in item ? item.of : undefined;
  const conversation = useTalk(
    of === undefined
      ? item.type === "new"
        ? item
        : undefined
      : { type: "conversation", of },
    spaceKey,
    OUTBOX,
  );
  const used = usedSide.use() === "right";
  const isTalk = item.type === "conversation" || item.type === "new";
  useReadInbox(conversation.workspace?.inbox, isTalk ? of : undefined);
  if (item.type === "conversation" || item.type === "new")
    return (
      <>
        <TalkView
          conversation={conversation}
          beside
          controls={
            covers ? null : (
              <IconButton
                label="Change places with the left"
                side="bottom"
                onClick={() => changeSpace(spaceKey, swap)}
              >
                <ArrowLeftRightIcon />
              </IconButton>
            )
          }
        />
        {used ? <ModelQuickPicks conversation={conversation} /> : null}
      </>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className="truncate px-4 pb-1 text-xs text-muted-foreground">
        From{" "}
        {titleOf(
          conversation.workspace,
          conversation.workspace?.conversations.find(({ id }) => id === of),
        )}
      </p>
      <div className="min-h-0 flex-1">
        <ToolView
          tool={item.type}
          conversation={conversation}
          covers={covers}
        />
      </div>
    </div>
  );
}

function useFace(
  item: Item,
  workspace: Workspace | undefined,
): { name: string; icon: LucideIcon } {
  const artifacts = useArtifacts();
  const picked = usePicked("of" in item ? (item.of ?? 0) : 0);
  const viewed = useViewedFile();
  switch (item.type) {
    case "conversation":
      return {
        name: titleOf(
          workspace,
          workspace?.conversations.find(({ id }) => id === item.of),
        ),
        icon: MessageSquareIcon,
      };
    case "new":
      return { name: "New conversation", icon: SquarePenIcon };
    case "terminal":
      return { name: item.title, icon: SquareTerminalIcon };
    case "artifact": {
      const own = artifacts?.filter((one) => one.conversationId === item.of);
      const shown =
        artifacts?.find((one) => one.id === picked?.id) ??
        (own?.length === 1 ? own[0] : undefined);
      return { ...TOOLS.artifact, ...(shown && { name: shown.title }) };
    }
    case "files":
      return viewed?.conversationId === item.of && viewed !== undefined
        ? { ...TOOLS.files, name: fileName(viewed.path) }
        : TOOLS.files;
    default:
      return TOOLS[item.type];
  }
}

function StripItem({
  item,
  workspace,
  selected,
  onOpen,
  onClose,
}: {
  item: Item;
  workspace: Workspace | undefined;
  selected: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { name, icon: Icon } = useFace(item, workspace);
  // With many open, the strip scrolls to the one in view.
  const own = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) own.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const unread = useUnreadSet();
  const info =
    item.type === "conversation"
      ? workspace?.conversations.find(({ id }) => id === item.of)
      : undefined;
  const state =
    info === undefined || workspace === undefined
      ? undefined
      : markState(workspace, info, unread);
  let mark: ReactNode = <Icon />;
  if (state !== undefined && state.kind !== "idle" && !selected)
    mark = <StatusIcon status={statusOf(state.kind)} dot />;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the buttons in it are what a key or a reader uses
    <div
      ref={own}
      onMouseDown={(event) => {
        // Else the row scrolls with the pointer.
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button === 1) onClose();
      }}
      className={cn(
        "group/item relative flex h-7.5 max-w-52 shrink-0 items-center rounded-lg text-xs text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
        selected && "bg-foreground/8 text-foreground hover:bg-foreground/8",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        title={name}
        onClick={onOpen}
        className={cn(
          "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0",
          selected && "pr-7",
        )}
      >
        {mark}
        <span className="truncate">{name}</span>
      </button>
      <button
        type="button"
        aria-label={`Close ${name}`}
        onClick={onClose}
        className={cn(
          "absolute right-1 grid size-5 place-items-center rounded-md outline-none hover:bg-foreground/10 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3",
          !selected && "bg-muted opacity-0 group-hover/item:opacity-100",
        )}
      >
        <XIcon />
      </button>
    </div>
  );
}
