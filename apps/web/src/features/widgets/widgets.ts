// The widgets there are, whoever made them: each a description from Core and the component that draws its content. A
// place that shows widgets (Home) asks here and does not know where one came from.
import type { WidgetInfo, Workspace } from "@workstation/protocol";
import type { Component, StudioWidgetProps } from "@workstation/studio-api";
import { createContext, createElement, useContext, useMemo } from "react";
import { useStudios } from "@/features/studios/runtime.ts";
import type { Board } from "@/state/board.ts";
import { OwnWidgetView } from "./OwnWidgetView.tsx";
import { useWidgetState } from "./surfaces.ts";

/** What the app's own widgets draw from. */
export type WidgetHost = {
  workspace: Workspace;
  board: Board;
  onOpen: (conversation: number) => void;
};

export const WidgetHostContext = createContext<WidgetHost | undefined>(
  undefined,
);

export function useWidgetHost(): WidgetHost {
  const host = useContext(WidgetHostContext);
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
          ...Object.values(loaded).flatMap(({ info, widgets }) =>
            (info.widgets ?? []).flatMap((item) => {
              const component = widgets.get(item.id);
              return component === undefined ? [] : [{ info: item, component }];
            }),
          ),
          ...(made ?? []).map((info) => ({ info, component: viewOf(info.id) })),
        ].map((widget) => [widget.info.id, widget]),
      ),
    [loaded, made],
  );
}
