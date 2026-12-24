// A free canvas for notes, drawings and shapes, without edges: the wheel or the space bar with a drag moves over it,
// Ctrl and the wheel come closer. It tells what was added, changed or removed, so a screen and an agent can both work
// on one canvas; keeping it is up to the screen.
import { Button, cn, IconButton } from "@workstation/ui";
import { ScanIcon } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { ItemView, TextField } from "./canvas/Item.tsx";
import { TOOLS, type Tool, Toolbar } from "./canvas/Toolbar.tsx";
import { useView } from "./canvas/view.ts";
import {
  type Box,
  boxOf,
  type CanvasChange,
  type CanvasItem,
  changed,
  moved,
  opposite,
  tidy,
  touches,
} from "./canvas-items.ts";
import { startDrag } from "./drag.ts";
import type { Tint } from "./tint.ts";

export type { CanvasChange, CanvasItem };
export { changed as withCanvasChange };

export type CanvasProps = {
  /** What it is, for those who hear it. */
  label: string;
  /** From the lowest to the top one. */
  items: readonly CanvasItem[];
  /** Without it the canvas is only looked at. */
  onChange?(change: CanvasChange): void;
  /** Which are selected now. */
  onSelect?(ids: readonly string[]): void;
  /** Give it a height. */
  className?: string;
};

const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
const nameOf = (item: CanvasItem) =>
  (item.kind === "stroke" ? "" : item.text) ||
  {
    note: "Note",
    box: "Box",
    ellipse: "Circle",
    arrow: "Arrow",
    stroke: "Drawing",
  }[item.kind];

export function Canvas({
  label,
  items,
  onChange,
  onSelect,
  className,
}: CanvasProps) {
  const root = useRef<HTMLDivElement>(null);
  const { view, setView, at, scaleTo, showAll } = useView(root, items);
  const [tool, setTool] = useState<Tool>(
    onChange === undefined ? "hand" : "select",
  );
  const [color, setColor] = useState<Tint>();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [writing, setWriting] = useState<string>();
  /** What a drag has made of things so far. */
  const [draft, setDraft] = useState<CanvasChange>();
  const [frame, setFrame] = useState<Box>();
  const [space, setSpace] = useState(false);
  const past = useRef<{ undo: CanvasChange[]; redo: CanvasChange[] }>({
    undo: [],
    redo: [],
  });
  const drawn = draft === undefined ? items : changed(items, draft);
  const picked = drawn.filter(({ id }) => chosen.includes(id));
  const still = onChange === undefined;

  const choose = (ids: readonly string[]) => {
    setChosen(ids);
    onSelect?.(ids);
  };
  const run = (change: CanvasChange, keep: "undo" | "redo" = "undo") => {
    if (change.put.length === 0 && change.remove.length === 0) return;
    past.current[keep].push(opposite(items, change));
    onChange?.(change);
  };
  const change = (next: CanvasChange) => {
    past.current.redo = [];
    run(next);
  };
  const back = (from: "undo" | "redo") => {
    const last = past.current[from].pop();
    if (last !== undefined) run(last, from === "undo" ? "redo" : "undo");
  };
  const remove = () => {
    change({ put: [], remove: picked.map(({ id }) => id) });
    choose([]);
  };

  /** Follows a drag that makes `next` of things, kept when it ends. */
  const follow = (
    event: PointerEvent,
    next: (at: {
      x: number;
      y: number;
      dx: number;
      dy: number;
    }) => CanvasChange,
    done?: (last: CanvasChange) => void,
  ) => {
    let last: CanvasChange | undefined;
    startDrag(event, {
      move: ({ x, y, dx, dy }) => {
        last = next({
          ...at(x, y),
          dx: dx / view.scale,
          dy: dy / view.scale,
        });
        setDraft(last);
      },
      end: (kept) => {
        setDraft(undefined);
        if (!kept || last === undefined) return;
        change(last);
        done?.(last);
      },
    });
  };

  const pan = (event: PointerEvent) =>
    startDrag(event, {
      move: ({ dx, dy }) =>
        setView({ ...view, x: view.x + dx, y: view.y + dy }),
      end: () => undefined,
    });

  const draw = (event: PointerEvent) => {
    const from = at(event.clientX, event.clientY);
    const points = [tidy(from.x), tidy(from.y)];
    const item = { id: newId(), kind: "stroke", color, points } as const;
    // Every pointer event counts here, also the first few px.
    const target = root.current;
    const { pointerId } = event;
    const move = (now: globalThis.PointerEvent) => {
      if (now.pointerId !== pointerId) return;
      for (const each of now.getCoalescedEvents?.() ?? [now]) {
        const { x, y } = at(each.clientX, each.clientY);
        const [lastX = 0, lastY = 0] = points.slice(-2);
        if (Math.hypot(x - lastX, y - lastY) * view.scale > 2)
          points.push(tidy(x), tidy(y));
      }
      setDraft({ put: [{ ...item, points: [...points] }], remove: [] });
    };
    const stop = (now: globalThis.PointerEvent) => {
      if (now.pointerId !== pointerId) return;
      target?.removeEventListener("pointermove", move);
      target?.removeEventListener("pointerup", stop);
      target?.removeEventListener("pointercancel", stop);
      setDraft(undefined);
      if (now.type === "pointerup")
        change({ put: [{ ...item, points }], remove: [] });
    };
    target?.setPointerCapture(pointerId);
    target?.addEventListener("pointermove", move);
    target?.addEventListener("pointerup", stop);
    target?.addEventListener("pointercancel", stop);
  };

  const erase = (event: PointerEvent) => {
    const gone = new Set<string>();
    const wipe = (x: number, y: number) => {
      const id = document
        .elementFromPoint(x, y)
        ?.closest<SVGElement>("[data-item]")?.dataset.item;
      if (id === undefined || gone.has(id)) return;
      gone.add(id);
      setDraft({ put: [], remove: [...gone] });
    };
    const move = (now: globalThis.PointerEvent) =>
      wipe(now.clientX, now.clientY);
    const stop = () => {
      window.removeEventListener("pointermove", move);
      setDraft(undefined);
      change({ put: [], remove: [...gone] });
    };
    wipe(event.clientX, event.clientY);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
  };

  const addNote = (x: number, y: number) => {
    const note = {
      id: newId(),
      kind: "note",
      x: tidy(x),
      y: tidy(y),
      w: 180,
      h: 120,
      text: "",
      color,
    } as const;
    change({ put: [note], remove: [] });
    setTool("select");
    choose([note.id]);
    setWriting(note.id);
  };

  const make = (event: PointerEvent, kind: "box" | "ellipse" | "arrow") => {
    const from = at(event.clientX, event.clientY);
    const shape = {
      id: newId(),
      kind,
      color,
      x: tidy(from.x),
      y: tidy(from.y),
    };
    follow(
      event,
      ({ x, y }) => {
        const [w, h] = [tidy(x - from.x), tidy(y - from.y)];
        const item = { ...shape, w, h };
        return {
          put: [kind === "arrow" ? item : { ...item, ...boxOf(item) }],
          remove: [],
        };
      },
      () => {
        setTool("select");
        choose([shape.id]);
      },
    );
  };

  const down = (event: PointerEvent) => {
    if (
      event.button === 1 ||
      space ||
      (tool === "hand" && event.button === 0)
    ) {
      event.preventDefault();
      if (event.button === 0) return pan(event);
      // The middle button does not count as a drag's.
      const move = (now: globalThis.PointerEvent) =>
        setView((last) => ({
          ...last,
          x: last.x + now.movementX,
          y: last.y + now.movementY,
        }));
      window.addEventListener("pointermove", move);
      window.addEventListener(
        "pointerup",
        () => window.removeEventListener("pointermove", move),
        { once: true },
      );
      return;
    }
    if (event.button !== 0 || still) return;
    if (tool === "pen") return draw(event);
    if (tool === "eraser") return erase(event);
    if (tool === "box" || tool === "ellipse" || tool === "arrow")
      return make(event, tool);
    if (tool === "note") {
      event.preventDefault();
      const { x, y } = at(event.clientX, event.clientY);
      return addNote(x - 90, y - 20);
    }
    // The empty canvas: a frame around what to select.
    if (!event.shiftKey) choose([]);
    const had = event.shiftKey ? chosen : [];
    const from = at(event.clientX, event.clientY);
    startDrag(event, {
      move: ({ x, y }) => {
        const to = at(x, y);
        const box = {
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          w: Math.abs(to.x - from.x),
          h: Math.abs(to.y - from.y),
        };
        setFrame(box);
        choose([
          ...new Set([
            ...had,
            ...items
              .filter((item) => touches(boxOf(item), box))
              .map(({ id }) => id),
          ]),
        ]);
      },
      end: () => setFrame(undefined),
    });
  };

  const grab = (event: PointerEvent, item: CanvasItem) => {
    if (tool !== "select" || space || event.button !== 0) return;
    event.stopPropagation();
    const ids = event.shiftKey
      ? chosen.includes(item.id)
        ? chosen.filter((id) => id !== item.id)
        : [...chosen, item.id]
      : chosen.includes(item.id)
        ? chosen
        : [item.id];
    choose(ids);
    if (still) return;
    const moving = items.filter(({ id }) => ids.includes(id));
    follow(event, ({ dx, dy }) => ({
      put: moving.map((one) => moved(one, dx, dy)),
      remove: [],
    }));
  };

  const stretch = (event: PointerEvent, item: CanvasItem) => {
    event.stopPropagation();
    if (item.kind === "stroke") return;
    const least = item.kind === "arrow" ? Number.NEGATIVE_INFINITY : 24;
    follow(event, ({ dx, dy }) => ({
      put: [
        {
          ...item,
          w: tidy(Math.max(least, item.w + dx)),
          h: tidy(Math.max(least, item.h + dy)),
        },
      ],
      remove: [],
    }));
  };

  const press = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLTextAreaElement) return;
    const far = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const by = event.shiftKey ? 10 : 1;
    const nudge = {
      arrowleft: [-by, 0],
      arrowright: [by, 0],
      arrowup: [0, -by],
      arrowdown: [0, by],
    }[key];
    const other = TOOLS.find((item) => item.key === key);
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (key === " " && !(event.target as Element).closest("button")) {
      done();
      return setSpace(true);
    }
    if (key === "escape") {
      choose([]);
      return setTool(still ? "hand" : "select");
    }
    if (still) return;
    if (far && key === "z") {
      done();
      return back(event.shiftKey ? "redo" : "undo");
    }
    if (far && key === "a") {
      done();
      return choose(items.map(({ id }) => id));
    }
    if (far && key === "d" && picked.length > 0) {
      done();
      const copies = picked.map((item) => ({
        ...moved(item, 16, 16),
        id: newId(),
      }));
      change({ put: copies, remove: [] });
      return choose(copies.map(({ id }) => id));
    }
    if (far || event.altKey) return;
    if ((key === "delete" || key === "backspace") && picked.length > 0) {
      done();
      return remove();
    }
    if (nudge !== undefined && picked.length > 0) {
      done();
      return change({
        put: picked.map((item) => moved(item, nudge[0] ?? 0, nudge[1] ?? 0)),
        remove: [],
      });
    }
    const [one] = picked;
    if (key === "enter" && one !== undefined && canWrite(one)) {
      done();
      return setWriting(one.id);
    }
    if (other !== undefined) {
      done();
      setTool(other.id);
    }
  };

  const [only] = picked.length === 1 ? picked : [];
  const pinch = 1 / view.scale;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the canvas, whatever in it has the focus
    <div
      ref={root}
      onKeyDown={press}
      onKeyUp={(event) => event.key === " " && setSpace(false)}
      onBlur={() => setSpace(false)}
      className={cn(
        "relative min-h-0 overflow-hidden rounded-lg bg-muted/30",
        className,
      )}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a drawing board with things in it */}
      <svg
        role="application"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: its keys work from here
        tabIndex={0}
        onPointerDown={down}
        onDoubleClick={(event) => {
          if (still || tool !== "select") return;
          if (event.target !== event.currentTarget) return;
          const { x, y } = at(event.clientX, event.clientY);
          addNote(x - 90, y - 20);
        }}
        className={cn(
          "absolute inset-0 size-full touch-none outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          space || tool === "hand"
            ? "cursor-grab active:cursor-grabbing"
            : tool !== "select" && "cursor-crosshair",
        )}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {drawn.map((item) => (
            // biome-ignore lint/a11y/useSemanticElements: SVG has no button
            <g
              key={item.id}
              data-item={item.id}
              role="button"
              tabIndex={0}
              aria-label={nameOf(item)}
              aria-pressed={chosen.includes(item.id)}
              onFocus={() => {
                if (!chosen.includes(item.id) && tool === "select")
                  choose([item.id]);
              }}
              onPointerDown={(event) => grab(event, item)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                if (!still && canWrite(item)) setWriting(item.id);
              }}
              className="outline-none"
            >
              <ItemView
                item={item}
                {...(writing !== item.id || item.kind === "stroke"
                  ? {}
                  : {
                      field: (
                        <TextField
                          text={item.text ?? ""}
                          className={cn(item.kind !== "note" && "text-center")}
                          onDone={(text) => {
                            setWriting(undefined);
                            if (text !== (item.text ?? ""))
                              change({ put: [{ ...item, text }], remove: [] });
                          }}
                        />
                      ),
                    })}
              />
            </g>
          ))}
          {picked.map((item) => {
            const box = boxOf(item);
            return (
              <rect
                key={item.id}
                x={box.x - 4 * pinch}
                y={box.y - 4 * pinch}
                width={box.w + 8 * pinch}
                height={box.h + 8 * pinch}
                rx={6 * pinch}
                fill="none"
                stroke="var(--primary)"
                strokeWidth={1.5 * pinch}
                className="pointer-events-none"
              />
            );
          })}
          {only === undefined || only.kind === "stroke" || still ? null : (
            // biome-ignore lint/a11y/noStaticElementInteractions: only for the pointer
            <circle
              cx={only.x + only.w}
              cy={only.y + only.h}
              r={6 * pinch}
              fill="var(--background)"
              stroke="var(--primary)"
              strokeWidth={2 * pinch}
              className="cursor-nwse-resize"
              onPointerDown={(event) => stretch(event, only)}
            />
          )}
          {frame === undefined ? null : (
            <rect
              x={frame.x}
              y={frame.y}
              width={frame.w}
              height={frame.h}
              className="fill-primary/10 stroke-primary/50"
              strokeWidth={pinch}
            />
          )}
        </g>
      </svg>
      {still ? null : (
        <Toolbar
          tool={tool}
          onTool={setTool}
          color={only?.color ?? color}
          onColor={(next) => {
            setColor(next);
            if (picked.length > 0)
              change({
                put: picked.map((item) => ({ ...item, color: next })),
                remove: [],
              });
          }}
          onUndo={
            past.current.undo.length === 0 ? undefined : () => back("undo")
          }
          onRedo={
            past.current.redo.length === 0 ? undefined : () => back("redo")
          }
          onDelete={picked.length === 0 ? undefined : remove}
        />
      )}
      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        <Button
          size="xs"
          variant="ghost"
          aria-label="As large as it is"
          className="text-muted-foreground tabular-nums"
          onClick={() => {
            const place = root.current?.getBoundingClientRect();
            scaleTo(1, (place?.width ?? 0) / 2, (place?.height ?? 0) / 2);
          }}
        >
          {Math.round(view.scale * 100)}%
        </Button>
        <IconButton label="Show all" onClick={showAll}>
          <ScanIcon />
        </IconButton>
      </div>
    </div>
  );
}

const canWrite = (item: CanvasItem) =>
  item.kind === "note" || item.kind === "box" || item.kind === "ellipse";
