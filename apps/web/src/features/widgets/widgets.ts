// The widgets there are, whoever made them: each a description from Core and the component that draws its content. A
// place that shows widgets (Home) asks here and does not know where one came from.
import type { WidgetInfo, Workspace } from "@workstation/protocol";
import type { Component, StudioWidgetProps } from "@workstation/studio-api";
import { createContext, createElement, useContext, useMemo } from "react";
import { useStudios } from "@/features/studios/runtime.ts";
import { StudioFrame } from "@/features/studios/StudioFrame.tsx";
import { type Board, boardOf } from "@/state/board.ts";
import { useUnreadSet } from "@/state/run-state.ts";
import { OwnWidgetView } from "./OwnWidgetView.tsx";
import { useWidgetState } from "./surfaces.ts";

/** Where widgets are drawn: the whole app, or a project's page. */
export type WidgetPlace = {
  workspace: Workspace | undefined;
  projectId?: string;
  onOpen: (conversation: number) => void;
};

export const WidgetPlaceContext = createContext<WidgetPlace>({
  workspace: undefined,
  onOpen: () => {},
});

/** What the app's own widgets draw from. */
export type WidgetHost = {
  workspace: Workspace;
  board: Board;
  onOpen: (conversation: number) => void;
};

/** Undefined until the workspace is in. */
export function useWidgetHostSoon(): WidgetHost | undefined {
  const { workspace, projectId, onOpen } = useContext(WidgetPlaceContext);
  const unread = useUnreadSet();
  return useMemo(
    () =>
      workspace === undefined
        ? undefined
        : { workspace, board: boardOf(workspace, projectId, unread), onOpen },
    [workspace, projectId, unread, onOpen],
  );
}

/** For a widget, which is drawn only once the workspace is in. */
export function useWidgetHost(): WidgetHost {
  const host = useWidgetHostSoon();
  if (host === undefined) throw new Error("A widget is drawn outside a page.");
  return host;
}

export type Widget = {
  info: WidgetInfo;
  component: Component<StudioWidgetProps>;
  /** It has nothing to show now, so it takes no place. */
  idle?: (host: WidgetHost) => boolean;
};

const own: Widget[] = [];

/** Adds the app's own widgets, once, as the app loads. */
export function addWidgets(widgets: readonly Widget[]): void {
  own.push(...widgets);
}

const views = new Map<string, Widget["component"]>();

/** One component for each widget of a studio. */
function studioView(studio: string, id: string): Widget["component"] {
  const view =
    views.get(id) ??
    ((props: StudioWidgetProps) => {
      const loaded = useStudios().loaded[studio];
      return loaded === undefined
        ? null
        : createElement(StudioFrame, {
            studio: loaded,
            part: {
              kind: "widget",
              id: id.slice(studio.length + 1),
              props,
            },
          });
    });
  views.set(id, view);
  return view;
}

/** One component for each of the owner's own widgets, kept so that a change of the list does not start them again. */
function viewOf(id: string): Widget["component"] {
  const view =
    views.get(id) ??
    ((props: StudioWidgetProps) =>
      createElement(OwnWidgetView, { id, ...props }));
  views.set(id, view);
  return view;
}

/** Every widget there is now, by its id. */
export function useWidgets(): ReadonlyMap<string, Widget> {
  const { loaded } = useStudios();
  const made = useWidgetState()?.own;
  return useMemo(
    () =>
      new Map(
        [
          ...own,
          ...Object.values(loaded).flatMap(({ info, web }) =>
            web === undefined
              ? []
              : (info.widgets ?? []).map((item) => ({
                  info: item,
                  component: studioView(info.id, item.id),
                })),
          ),
          ...(made ?? []).map((info) => ({ info, component: viewOf(info.id) })),
        ].map((widget) => [widget.info.id, widget]),
      ),
    [loaded, made],
  );
}
