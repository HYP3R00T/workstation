// One conversation in the list, and a run of them.

import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { type MouseEvent, type ReactNode, useState } from "react";
import { markState } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { asksBehind } from "@/state/window/tabs.ts";
import { projectName } from "./in-project.ts";
import { conversationMenu, MoreMenu, WithContextMenu } from "./list-menus.tsx";
import type { Actions, Entry } from "./list-types.ts";
import { RunStateDot, RunStateIcon } from "./RunStateMark.tsx";

/**
 * Where a project's conversations start, in pixels: exactly the project's name, so each one's first letter sits right
 * under the project's (its icon starts 12 in, is 16 wide and 8 apart from the name). The workers a coordinator started
 * are in the same list, at the same place.
 */
export const NAME_X = 36;

/** An icon before a title and the gap after it: the icon sits under the project's, its title under the name. */
export const ICON_STEP = 24;

/**
 * A conversation row's status, only while there is one: a dot at the right end while it works, the words when it waits
 * on you, and an icon before the title when it failed. A row that is done has neither and a dim title, opened or not, so
 * the list stays calm.
 */
function markOf(
  conversation: ConversationInfo,
  workspace: Workspace,
  unread: ReadonlySet<number>,
): { icon?: ReactNode; trailing?: ReactNode; quiet?: boolean } {
  const state = markState(workspace, conversation, unread);
  if (state.kind === "idle") return { quiet: true };
  if (state.kind === "failed") return { icon: <RunStateIcon state={state} /> };
  if (state.kind === "waiting")
    return { trailing: <span className="text-info">needs you</span> };
  return { trailing: <RunStateDot state={state} /> };
}

export function ConversationList({
  conversations,
  workspace,
  selectedId,
  actions,
  inset = 12,
  showProject = false,
  limit,
}: {
  conversations: ConversationInfo[];
  workspace: Workspace;
  /** Name each conversation's project after its title, for a list that mixes projects. */
  showProject?: boolean;
  selectedId: number | undefined;
  actions: Actions;
  /** Pixels before each title; a conversation has no icon, so this is where its text starts. */
  inset?: number;
  /** Show only this many, newest first, with Show more for the rest; the open conversation always shows. */
  limit?: number;
}) {
  const [all, setAll] = useState(false);
  if (conversations.length === 0) return null;
  const extra = limit === undefined ? 0 : conversations.length - limit;
  const shown =
    all || limit === undefined || extra <= 0
      ? conversations
      : conversations.filter(
          (item, index) => index < limit || item.id === selectedId,
        );
  return (
    <ul>
      {shown.map((conversation) => {
        const mark = markOf(conversation, workspace, actions.unread);
        return (
          <li key={conversation.id}>
            <Row
              inset={
                mark.icon === undefined
                  ? inset
                  : Math.max(12, inset - ICON_STEP)
              }
              label={conversation.title}
              {...(showProject
                ? { note: projectName(workspace, conversation) }
                : {})}
              selected={conversation.id === selectedId}
              {...mark}
              onOpen={(event) =>
                actions.open(conversation.id, asksBehind(event))
              }
              opens={conversation.id}
              menuLabel={`${conversation.title} options`}
              menu={conversationMenu(conversation, workspace, actions)}
            />
          </li>
        );
      })}
      {extra <= 0 ? null : (
        <li>
          {/* A quiet link, not another row: smaller muted text, no row background, the text brightens on hover. */}
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            style={{ paddingLeft: inset }}
            className="mx-1.5 flex h-6 items-center text-xs text-muted-foreground outline-none transition-colors duration-(--motion-duration) hover:text-foreground hover:underline underline-offset-2 focus-visible:text-foreground focus-visible:underline"
          >
            {all ? "Show less" : `Show ${extra} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

/**
 * One row of the list. Its "…" button sits inside it, the row's own height, and appears on hover, on focus, while its
 * menu is open, and always on touch screens. Right-click opens the same menu.
 */
export function Row({
  leading,
  inset = 12,
  icon,
  label,
  title,
  selected = false,
  strong = false,
  expanded,
  heading = false,
  muted = false,
  quiet = false,
  trailing,
  note,
  onOpen,
  opens,
  menu,
  menuLabel,
  contextOnly = false,
  aside,
  asideStays = false,
}: {
  /** A control drawn before the row's main button, such as a project's expand arrow. */
  leading?: ReactNode;
  /** Pixels between the row's left edge (or its leading control) and its first icon or text. */
  inset?: number;
  icon?: ReactNode;
  label: string;
  title?: string;
  selected?: boolean;
  /** A project's row. */
  strong?: boolean;
  /** Set on a row that opens and closes something: whether it is open. */
  expanded?: boolean;
  /** A section's heading, smaller and not clickable. */
  heading?: boolean;
  /** An action rather than an item, such as "New conversation". */
  muted?: boolean;
  /** A conversation that is done: dim. */
  quiet?: boolean;
  /** A mark at the right end, which gives its place to the "…" button or `aside` while that shows. */
  trailing?: ReactNode;
  /** Quiet text after the label, such as the project a pinned conversation belongs to. */
  note?: string;
  /** A click on the row, with the left or the middle button. */
  onOpen?: (event: MouseEvent) => void;
  /** The conversation a click opens, which is read while the pointer rests on the row. */
  opens?: number | undefined;
  menu?: Entry[];
  menuLabel?: string;
  /** The menu opens by right-click only: no "…" button on the row. */
  contextOnly?: boolean;
  /** A control at the row's right end, its own click target apart from the row's. */
  aside?: ReactNode;
  /** `aside` shows all the time, so a mark stands before it. */
  asideStays?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const className = cn(
    "flex min-w-0 flex-1 items-center gap-2 self-stretch text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    // A mark sits where the button comes on hover, in the middle of its place. On touch screens the button always shows.
    aside !== undefined
      ? trailing === undefined || asideStays
        ? "pr-9"
        : "pr-2 pointer-coarse:pr-9"
      : menu === undefined || contextOnly
        ? "pr-2"
        : trailing === undefined
          ? "pr-8"
          : "pr-2 pointer-coarse:pr-8",
    heading
      ? "cursor-default text-xs font-medium text-muted-foreground"
      : "text-sm",
    strong && "font-medium",
    muted && "text-muted-foreground",
    quiet && !selected && "text-muted-foreground",
  );
  const children = (
    <>
      {icon === undefined ? null : (
        <span
          className={cn(
            "flex items-center gap-1 [&_svg:not([class*='size-'])]:size-4",
            selected ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {note === undefined ? null : (
        <span className="max-w-[40%] shrink-0 truncate text-xs font-normal text-muted-foreground/70">
          {note}
        </span>
      )}
      {trailing === undefined ? null : (
        <span
          className={cn(
            "flex min-w-5 items-center justify-end gap-1 text-xs font-normal text-muted-foreground tabular-nums",
            // Only out of sight: a screen reader still says it with the row's name.
            !asideStays &&
              "transition-opacity duration-(--motion-duration) group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 group-has-data-popup-open/row:opacity-0",
          )}
        >
          {trailing}
        </span>
      )}
    </>
  );
  const body = (
    <div
      className={cn(
        "group/row relative mx-1.5 my-0.5 flex items-center rounded-[9px]",
        heading ? "h-7" : "h-8",
        !heading && "hover:bg-sidebar-accent",
        (selected || menuOpen) && !heading && "bg-sidebar-accent",
        selected && "font-medium text-sidebar-accent-foreground",
      )}
    >
      {leading}
      {heading ? (
        <span className={className} style={{ paddingLeft: inset }}>
          {children}
        </span>
      ) : (
        <button
          type="button"
          className={className}
          style={{ paddingLeft: inset }}
          onClick={onOpen}
          onAuxClick={(event) => {
            if (event.button === 1) onOpen?.(event);
          }}
          {...(opens === undefined ? {} : threadButton(opens))}
          title={title}
          aria-current={selected ? "page" : undefined}
          aria-expanded={expanded}
        >
          {children}
        </button>
      )}
      {aside === undefined ? null : (
        <span className="absolute inset-y-0 right-1 flex items-center">
          {aside}
        </span>
      )}
      {menu === undefined || contextOnly ? null : (
        <MoreMenu
          label={menuLabel}
          entries={menu}
          onOpenChange={setMenuOpen}
          className="inset-y-0 right-0 w-8 rounded-r-md"
        />
      )}
    </div>
  );
  if (menu === undefined) return body;
  return (
    <WithContextMenu entries={menu} onOpenChange={setMenuOpen}>
      {body}
    </WithContextMenu>
  );
}
