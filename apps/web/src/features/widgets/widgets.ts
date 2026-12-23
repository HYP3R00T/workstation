// The widgets there are, whoever made them: each a description from Core and the component that draws its content. A
// place that shows widgets (Home) asks here and does not know where one came from.
import type { WidgetInfo } from "@workstation/protocol";
import type { Component, StudioWidgetProps } from "@workstation/studio-api";
import { createElement, useMemo } from "react";
import { useStudios } from "@/features/studios/runtime.ts";
import { StudioFrame } from "@/features/studios/StudioFrame.tsx";
import { OwnWidgetView } from "./OwnWidgetView.tsx";
import { useWidgetState } from "./surfaces.ts";

export type Widget = {
  info: WidgetInfo;
  component: Component<StudioWidgetProps>;
};

const views = new Map<string, Widget["component"]>();

/** One component for each widget of a studio. */
function studioView(studio: string, id: string): Widget["component"] {
  const view =
    views.get(id) ??
    ((props: StudioWidgetProps) => {
      const loaded = useStudios().loaded[studio];
      if (loaded?.web === undefined)
        return createElement(
          "p",
          { className: "text-xs text-muted-foreground" },
          loaded?.error,
        );
      return createElement(StudioFrame, {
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
          ...Object.values(loaded).flatMap(({ info, web, error }) =>
            web === undefined && error === undefined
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
