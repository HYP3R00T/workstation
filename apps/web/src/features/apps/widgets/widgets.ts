// The widgets there are, whoever made them: each a description from Core and the component that draws its content. A
// place that shows widgets (Home) asks here and does not know where one came from.
import type { WidgetInfo } from "@workstation/protocol";
import type { Component, StudioWidgetProps } from "@workstation/studio-api";
import { createElement, useContext, useMemo } from "react";
import { readable, studioPath } from "@/features/apps/studios/frame-paths.ts";
import { useStudios } from "@/features/apps/studios/runtime.ts";
import { StudioFrame } from "@/features/apps/studios/StudioFrame.tsx";
import { call } from "@/lib/api.ts";
import { MostHeightContext } from "./heights.ts";
import { OwnWidgetView } from "./OwnWidgetView.tsx";
import { useWidgetState } from "./surfaces.ts";
import { WidgetPage } from "./WidgetPage.tsx";
import { isApp } from "./widget-reads.ts";

export type Widget = {
  info: WidgetInfo;
  component: Component<StudioWidgetProps>;
};

const views = new Map<string, Widget["component"]>();
const files = new Map<string, Widget["component"]>();

/** One component for each widget of a studio. */
function studioView(studio: string, id: string): Widget["component"] {
  const view =
    views.get(id) ??
    ((props: StudioWidgetProps) => {
      const loaded = useStudios().loaded[studio];
      const most = useContext(MostHeightContext);
      if (loaded?.web === undefined)
        return createElement(
          "p",
          { className: "text-xs text-muted-foreground" },
          loaded?.error,
        );
      // It fills the height it is given, so where its card would be as high as what it shows, it gets the most.
      return createElement(
        "div",
        { style: { height: most ?? "100%" } },
        createElement(StudioFrame, {
          studio: loaded,
          part: {
            kind: "widget",
            id: id.slice(studio.length + 1),
            props,
          },
        }),
      );
    });
  views.set(id, view);
  return view;
}

/** One component for each widget of a studio that is a file. It needs none of the studio's screens. */
function fileView(studio: string, id: string): Widget["component"] {
  const name = id.slice(studio.length + 1);
  const address = (path: string) =>
    isApp(path) ? readable(path) : studioPath(studio, path);
  const view =
    files.get(id) ??
    ((props: StudioWidgetProps) => {
      const info = useStudios().loaded[studio]?.info.widgets?.find(
        (item) => item.id === id,
      );
      if (info?.page === undefined) return null;
      return createElement(WidgetPage, {
        id,
        title: info.title,
        page: `/api/studios/${studio}/widgets/${name}/page`,
        version: info.page,
        projectId: props.projectId,
        address,
        studio,
        onAnswer: (value) =>
          call("POST", studioPath(studio, `/widgets/${name}`), value),
      });
    });
  files.set(id, view);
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
            (info.widgets ?? []).flatMap((item) =>
              item.page !== undefined
                ? [{ info: item, component: fileView(info.id, item.id) }]
                : web === undefined && error === undefined
                  ? []
                  : [{ info: item, component: studioView(info.id, item.id) }],
            ),
          ),
          ...(made ?? []).map((info) => ({ info, component: viewOf(info.id) })),
        ].map((widget) => [widget.info.id, widget]),
      ),
    [loaded, made],
  );
}
