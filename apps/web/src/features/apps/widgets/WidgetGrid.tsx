// The widgets of one page: each as wide as it was given and as high as what it shows, up to a limit, standing close together
// in order (pack.ts). What is more than the limit scrolls inside its card. While arranging, a widget is dragged to where
// another one sits, resized by its corner, taken off or added, and the same is done with the keys on the one in focus:
// arrows move it, Shift and arrows resize it, Delete takes it off. One given a height keeps it, until it is told to fit.
import type { Placed } from "@workstation/protocol";
import { Button, cn, IconButton, InfoTip } from "@workstation/ui";
import {
  FoldVerticalIcon,
  GripVerticalIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import {
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { PointButton } from "@/features/apps/studios/PointButton.tsx";
import { AddWidget, Original } from "./arranging.tsx";
import { useIdle } from "./idle.ts";
import {
  layoutOf,
  movedTo,
  pixelsOf,
  ROW,
  resized,
  rowsOf,
  sized,
} from "./layout.ts";
import { GAP, pack, widthOn } from "./pack.ts";
import { WidgetPlaceContext } from "./place.ts";
import { arrange, useWidgetState } from "./surfaces.ts";
import { WidgetFrame } from "./WidgetFrame.tsx";
import { useWidgets, type Widget } from "./widgets.ts";

type Drag = {
  widget: string;
  /** The widget the pointer is over, so that a place is taken once and not back and forth. */
  over?: string | undefined;
  /** For a resize: where the pointer started, the size then, and whether that height was chosen already. */
  resize?: {
    x: number;
    y: number;
    from: Placed["size"];
    fixed: boolean;
  };
};

export function WidgetGrid({
  surface,
  arranging: asked,
  onArranged,
}: {
  surface: string;
  /** Whether it is arranged now, for a page with a menu of its own for that. Left out, it has its own button. */
  arranging?: boolean;
  onArranged?: () => void;
}) {
  const state = useWidgetState();
  const { projectId } = useContext(WidgetPlaceContext);
  const widgets = useWidgets();
  const idle = useIdle(projectId);
  const [own, setArranging] = useState(false);
  const arranging = asked ?? own;
  /** The layout as a drag has it so far. */
  const [draft, setDraft] = useState<readonly Placed[]>();
  const [drag, setDrag] = useState<Drag>();
  const [problem, setProblem] = useState<string>();
  const [said, setSaid] = useState("");
  /** How high the cards are that are as high as what they show. */
  const [heights, setHeights] = useState<Readonly<Record<string, number>>>({});
  const [page, setPage] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const measured = useCallback((element: HTMLDivElement | null) => {
    grid.current = element;
    if (element === null) return;
    const measure = () => setPage(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      grid.current = null;
      observer.disconnect();
    };
  }, []);
  const focused = useRef<string>(undefined);
  // Moving an element in the page takes its focus away; the one being moved gets it back.
  useLayoutEffect(() => {
    if (focused.current === undefined) return;
    cellOf(grid.current, focused.current)?.focus();
    focused.current = undefined;
  });
  if (state === undefined)
    return <p className="text-sm text-muted-foreground">Reading…</p>;
  const layout = draft ?? layoutOf(state, surface);
  const placed = layout.flatMap(({ widget: id, size, fixed = false }) => {
    const widget = widgets.get(id);
    // One whose studio is off keeps its place for when it is back.
    if (widget === undefined) return [];
    const most = pixelsOf((fixed ? size : widget.info.size)[1]);
    const height = fixed ? most : (heights[id] ?? most);
    return [{ widget, size, fixed, most, height }];
  });
  const showing = placed.filter(
    ({ widget: { info } }) => arranging || !idle(info.id),
  );
  const spots = pack(
    showing.map(({ widget: { info }, size, height, fixed }) => ({
      id: info.id,
      width: widthOn(page, size[0]),
      height,
      fixed,
    })),
  );
  const spotOf = new Map(spots.map((spot) => [spot.id, spot]));
  const heightNow = (id: string, height: number) =>
    setHeights((now) => (now[id] === height ? now : { ...now, [id]: height }));
  const others = [...widgets.values()].filter(
    ({ info }) => !layout.some((item) => item.widget === info.id),
  );
  const save = async (next?: readonly Placed[]) =>
    setProblem(await arrange(surface, next));
  const change = (next: readonly Placed[], id: string, words: string) => {
    focused.current = id;
    setSaid(words);
    void save(next);
  };
  const remove = ({ info }: Widget) => {
    setSaid(`${info.title} taken off.`);
    void save(layout.filter((item) => item.widget !== info.id));
  };
  const onKey = (
    event: React.KeyboardEvent,
    at: number,
    { widget: { info }, size, fixed, height }: (typeof placed)[number],
  ) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const widget = placed[at]?.widget;
      if (widget !== undefined) remove(widget);
      focused.current = (placed[at + 1] ?? placed[at - 1])?.widget.info.id;
      return;
    }
    const step = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const [x = 0, y = 0] = step;
    if (event.shiftKey) {
      const next = sized(size[0] + x, rowsOf(height) + y);
      change(
        resized(layout, info.id, next, fixed || y !== 0),
        info.id,
        `${info.title}: ${next[0]} wide, ${next[1]} high.`,
      );
      return;
    }
    const to = at + x + y;
    const target = placed[to];
    if (target === undefined) return;
    change(
      movedTo(layout, info.id, target.widget.info.id),
      info.id,
      `${info.title}: ${to + 1} of ${placed.length}.`,
    );
  };
  const onMove = (event: React.PointerEvent) => {
    if (drag === undefined) return;
    if (drag.resize !== undefined) {
      const { x, y, from, fixed } = drag.resize;
      // A page with fewer columns has no width to choose.
      const wider =
        widthOn(page, from[0]) === from[0]
          ? (event.clientX - x) / ((page + GAP) / 12)
          : 0;
      const higher = (event.clientY - y) / ROW;
      setDraft(
        resized(
          layout,
          drag.widget,
          sized(from[0] + wider, from[1] + higher),
          fixed || Math.abs(higher) > 0.5,
        ),
      );
      return;
    }
    const over = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-cell]")?.dataset.cell;
    if (over === drag.over) return;
    setDrag({ ...drag, over });
    if (over !== undefined) setDraft(movedTo(layout, drag.widget, over));
  };
  const endDrag = (keep: boolean) => {
    if (keep && draft !== undefined) void save(draft);
    setDraft(undefined);
    setDrag(undefined);
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div
        className={cn(
          "flex max-w-full flex-wrap items-center gap-1 self-end rounded-lg bg-card/95 p-0.5",
          asked === false && problem === undefined && "hidden",
        )}
      >
        {problem === undefined ? null : (
          <p role="alert" className="px-2 text-xs text-destructive">
            {problem}
          </p>
        )}
        {arranging ? (
          <>
            <InfoTip label="Arranging">
              Drag to move, or use the arrow keys. Shift and arrows resize.
              Delete takes one off.
            </InfoTip>
            <AddWidget
              widgets={others}
              onAdd={({ info }) => {
                setSaid(`${info.title} added.`);
                void save([...layout, { widget: info.id, size: info.size }]);
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={state.surfaces[surface] === undefined}
              onClick={() => void save(undefined)}
            >
              Reset
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setArranging(false);
                onArranged?.();
              }}
            >
              Done
            </Button>
          </>
        ) : asked !== undefined ? null : (
          <>
            {layout.length === 0 ? null : <PointButton />}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setArranging(true)}
            >
              {layout.length === 0 ? <PlusIcon /> : <SlidersHorizontalIcon />}
              {layout.length === 0 ? "Add widgets" : "Customize"}
            </Button>
          </>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
      <div
        ref={measured}
        className="relative"
        style={{
          height: Math.max(0, ...spots.map(({ y, height }) => y + height)),
        }}
        onPointerMove={onMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
      >
        {placed.map((item, at) => {
          const { info } = item.widget;
          const spot = spotOf.get(info.id);
          return (
            <div
              key={info.id}
              data-cell={info.id}
              {...(arranging
                ? {
                    role: "group",
                    tabIndex: 0,
                    "aria-label": `${info.title}: arrows move, Shift and arrows resize, Delete takes it off`,
                    onKeyDown: (event) => onKey(event, at, item),
                    onPointerDown: (event) => {
                      const on = event.target as Element;
                      const grip = on.closest("[data-grip]") !== null;
                      // A finger on the card scrolls the page; on the grip it moves the card.
                      if (
                        !grip &&
                        (on.closest("button") || event.pointerType === "touch")
                      )
                        return;
                      grid.current?.setPointerCapture(event.pointerId);
                      setDrag({ widget: info.id, over: info.id });
                    },
                  }
                : {})}
              className={cn(
                spot === undefined && "hidden",
                "absolute rounded-[18px] outline-none",
                arranging &&
                  "cursor-grab select-none ring-1 ring-border focus-visible:ring-2 focus-visible:ring-ring",
                drag?.widget === info.id &&
                  "cursor-grabbing opacity-70 ring-2 ring-ring",
              )}
              style={
                spot && {
                  top: spot.y,
                  left: `calc((100% + ${GAP}px) * ${spot.x / 12})`,
                  width: `calc((100% + ${GAP}px) * ${spot.width / 12} - ${GAP}px)`,
                  height: spot.height,
                }
              }
            >
              <div className="h-full" inert={arranging}>
                <WidgetFrame
                  widget={item.widget}
                  most={item.fixed ? undefined : item.most}
                  onHeight={(height) => heightNow(info.id, height)}
                  {...(projectId === undefined ? {} : { projectId })}
                />
              </div>
              {arranging ? (
                <>
                  <span className="absolute top-2 right-2 flex items-center rounded-md bg-card">
                    <span
                      data-grip
                      className="grid size-7 touch-none place-items-center text-muted-foreground"
                    >
                      <GripVerticalIcon aria-hidden className="size-3.5" />
                    </span>
                    {item.fixed ? (
                      <IconButton
                        label="As high as what it shows"
                        onClick={() =>
                          void save(resized(layout, info.id, item.size, false))
                        }
                      >
                        <FoldVerticalIcon />
                      </IconButton>
                    ) : null}
                    <Original widget={item.widget} />
                    <IconButton
                      label={`Take off ${info.title}`}
                      onClick={() => remove(item.widget)}
                    >
                      <XIcon />
                    </IconButton>
                  </span>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={`Resize ${info.title}`}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      grid.current?.setPointerCapture(event.pointerId);
                      setDrag({
                        widget: info.id,
                        resize: {
                          x: event.clientX,
                          y: event.clientY,
                          from: [item.size[0], rowsOf(item.height)],
                          fixed: item.fixed,
                        },
                      });
                    }}
                    className="absolute right-0 bottom-0 size-6 cursor-nwse-resize touch-none after:absolute after:right-1.5 after:bottom-1.5 after:size-2.5 after:rounded-br after:border-r-2 after:border-b-2 after:border-muted-foreground"
                  />
                </>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const cellOf = (grid: HTMLElement | null, id: string) =>
  grid?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);
