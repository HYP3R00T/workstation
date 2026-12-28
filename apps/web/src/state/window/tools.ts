// What stands beside a conversation: its files, the steps of an answer, an artifact and so on. Each opens on the right
// side of the tab, whichever side its conversation is on.
import { useContext } from "react";
import {
  drop,
  itemOn,
  keyOf,
  type Space,
  spaceKey,
  TOOLS,
  type Tool,
} from "./tab-moves.ts";
import { changeSpace, openBeside, tabsNow, useSpace } from "./tabs.ts";
import { FilesContext } from "./talk-context.ts";

export type Tools = {
  /** The one in view, if it belongs to this conversation. */
  view: Tool | undefined;
  open: (tool: Tool) => void;
  /** Closes the one in view, and the right side when nothing is left there. */
  close: () => void;
};

function closed(space: Space): Space {
  if (space.studio !== undefined) return { ...space, right: false };
  const item = itemOn(space);
  const next = item === undefined ? space : drop(space, keyOf(item));
  return next.items.length === 0 ? { ...next, right: false } : next;
}

/** The tools of the conversation this is drawn in, or of the one given. */
export function useTools(id?: number): Tools {
  const here = useContext(FilesContext);
  const of = id ?? here;
  const place = useSpace();
  const item = place?.space.right === true ? itemOn(place.space) : undefined;
  return {
    view:
      item !== undefined && "of" in item && item.of === of
        ? TOOLS.find((tool) => tool === item.type)
        : undefined,
    open: (tool) => openBeside({ type: tool, of }, of),
    close: () => {
      const key = spaceKey(tabsNow());
      if (key !== undefined) changeSpace(key, closed);
    },
  };
}
