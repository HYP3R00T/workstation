// The widgets of one page, as a grid of twelve columns that they flow through in order, each taking its size and filling
// a gap it fits; a narrow page has one column. While arranging, a widget is dragged to where another one sits, resized by
// its corner, taken off or added, and the same is done with the keys on the one in focus: arrows move it, Shift and
// arrows resize it, Delete takes it off. What a widget draws scrolls inside it, so none changes the size of the page.
import { OWN_WIDGET, type Placed } from "@workstation/protocol";
import {
  Button,
  cn,
  IconButton,
  InfoTip,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import {
  GripVerticalIcon,
  PlusIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { NamedIcon } from "@/components/NamedIcon.tsx";
import { PointButton } from "@/features/studios/PointButton.tsx";
import { useIdle } from "./idle.ts";
import { layoutOf, movedTo, resized, sized } from "./layout.ts";
import { WidgetPlaceContext } from "./place.ts";
import {
  arrange,
  deleteWidget,
  originalWidget,
  useWidgetState,
} from "./surfaces.ts";
import { WidgetFrame } from "./WidgetFrame.tsx";
import { useWidgets, type Widget } from "./widgets.ts";

type Drag = {
  widget: string;
  /** The widget the pointer is over, so that a place is taken once and not back and forth. */
  over?: string | undefined;
  /** For a resize: where the pointer started, and the size and one column and row then. */
  resize?: {
    x: number;
    y: number;
    from: Placed["size"];
    column: number;
    row: number;
  };
};

export function WidgetGrid({
  surface,
  tools,
}: {
  surface: string;
  /** More to choose while arranging. */
  tools?: ReactNode;
}) {
  const state = useWidgetState();
  const { projectId } = useContext(WidgetPlaceContext);
  const widgets = useWidgets();
  const idle = useIdle(projectId);
  const [arranging, setArranging] = useState(false);
  /** The layout as a drag has it so far. */
  const [draft, setDraft] = useState<readonly Placed[]>();
  const [drag, setDrag] = useState<Drag>();
  const [problem, setProblem] = useState<string>();
  const [said, setSaid] = useState("");
  const grid = useRef<HTMLDivElement>(null);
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
  const placed = layout.flatMap(({ widget: id, size }) => {
    const widget = widgets.get(id);
    // One whose studio is off keeps its place for when it is back.
    return widget === undefined ? [] : [{ widget, size }];
  });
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
    { widget: { info }, size }: { widget: Widget; size: Placed["size"] },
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
      const next = sized(size[0] + x, size[1] + y);
      change(
        resized(layout, info.id, next),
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
      const { x, y, from, column, row } = drag.resize;
      setDraft(
        resized(
          layout,
          drag.widget,
          sized(
            from[0] + (event.clientX - x) / column,
            from[1] + (event.clientY - y) / row,
          ),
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
    <div className="@container flex min-w-0 flex-col gap-3">
      <div className="flex max-w-full flex-wrap items-center gap-1 self-end rounded-lg bg-card/95 p-0.5">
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
            {tools}
            <Button
              variant="ghost"
              size="sm"
              disabled={state.surfaces[surface] === undefined}
              onClick={() => void save(undefined)}
            >
              Reset
            </Button>
            <Button size="sm" onClick={() => setArranging(false)}>
              Done
            </Button>
          </>
        ) : (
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
        ref={grid}
        className="grid auto-rows-[4.5rem] grid-cols-1 gap-3 grid-flow-dense @xl:grid-cols-12"
        onPointerMove={onMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
      >
        {placed.map((item, at) => {
          const { info } = item.widget;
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
                !arranging && idle(info.id) && "hidden",
                "relative min-w-0 rounded-xl outline-none [grid-row:span_var(--rows)] @xl:[grid-column:span_var(--columns)]",
                arranging &&
                  "cursor-grab select-none ring-1 ring-border focus-visible:ring-2 focus-visible:ring-ring",
                drag?.widget === info.id &&
                  "cursor-grabbing opacity-70 ring-2 ring-ring",
              )}
              style={
                {
                  "--columns": item.size[0],
                  "--rows": item.size[1],
                } as CSSProperties
              }
            >
              <div className="h-full" inert={arranging}>
                <WidgetFrame
                  widget={item.widget}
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
                      const box = cellOf(
                        grid.current,
                        info.id,
                      )?.getBoundingClientRect();
                      if (box === undefined) return;
                      event.preventDefault();
                      event.stopPropagation();
                      grid.current?.setPointerCapture(event.pointerId);
                      setDrag({
                        widget: info.id,
                        resize: {
                          x: event.clientX,
                          y: event.clientY,
                          from: item.size,
                          // One column has no width to choose.
                          column:
                            box.width / item.size[0] >
                              (grid.current?.clientWidth ?? 0) / 11 &&
                            item.size[0] < 12
                              ? Number.POSITIVE_INFINITY
                              : box.width / item.size[0],
                          row: box.height / item.size[1],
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

/** For one of Workstation's own that was changed: the way back to how it came. */
function Original({ widget: { info } }: { widget: Widget }) {
  const shipped = useWidgetState()?.own.find(
    ({ id }) => id === info.id,
  )?.shipped;
  if (shipped?.changed !== true) return null;
  return (
    <IconButton
      label={shipped.newer ? "Take the newer one" : "Back to the original"}
      onClick={() => void originalWidget(info.id)}
    >
      <RotateCcwIcon className={shipped.newer ? "text-info" : undefined} />
    </IconButton>
  );
}

const cellOf = (grid: HTMLElement | null, id: string) =>
  grid?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);

/** The widgets that are not on the page, each added at its end. */
function AddWidget({
  widgets,
  onAdd,
}: {
  widgets: readonly Widget[];
  onAdd: (widget: Widget) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="sm" disabled={widgets.length === 0} />
        }
      >
        <PlusIcon />
        Add
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Add a widget"
        className="max-h-(--available-height) w-max max-w-(--available-width) min-w-64 gap-0 overflow-y-auto p-1"
      >
        {widgets.map((widget) => (
          <div key={widget.info.id} className="flex items-center">
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 flex-1 justify-start font-normal"
              onClick={() => onAdd(widget)}
            >
              <NamedIcon name={widget.info.icon} />
              <span className="min-w-0 flex-1 truncate text-left">
                {widget.info.title}
              </span>
              {widget.info.studio === undefined ? null : (
                <span className="text-xs text-muted-foreground">
                  {widget.info.studio}
                </span>
              )}
            </Button>
            {widget.info.id.startsWith(OWN_WIDGET) ? (
              <IconButton
                danger
                label={`Delete ${widget.info.title}`}
                onClick={() => void deleteWidget(widget.info.id)}
              >
                <Trash2Icon />
              </IconButton>
            ) : null}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
