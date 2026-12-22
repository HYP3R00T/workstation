// The widgets there are, whoever made them: each a description from Core and the component that draws its content. A
// place that shows widgets (Home) asks here and does not know where one came from.
import type { WidgetInfo, Workspace } from "@workstation/protocol";
import type { Component, StudioWidgetProps } from "@workstation/studio-api";
import { createContext, useContext, useMemo } from "react";
import type { Board } from "@/features/projects/board.ts";
import { useStudios } from "@/features/studios/runtime.ts";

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

/** Every widget there is now, by its id. */
export function useWidgets(): ReadonlyMap<string, Widget> {
  const { loaded } = useStudios();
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
        ].map((widget) => [widget.info.id, widget]),
      ),
    [loaded],
  );
}
