// Reordering a list by hand, the one way the app does it: a grip at the start of each row that a pointer drags (mouse,
// pen or touch) or the up and down arrow keys move. While a row is dragged the list shows the order it would have, so
// rows make room as it passes them and nothing floats; letting go keeps it. Give the list `listRef`, each row
// `data-reorder-row={index}` and draw the rows in `order()`, then put a ReorderGrip in each.
import { cn } from "cn";
import { GripVerticalIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Hint } from "./Hint.tsx";

export type Reorder = ReturnType<typeof useReorder>;

/** `onMove(from, to)` gets indices in the list as it is; it runs once, when a drag ends somewhere new or a key moves a row. */
export function useReorder(
  count: number,
  onMove: (from: number, to: number) => void,
) {
  const [drag, setDrag] = useState<{ from: number; to: number }>();
  const listRef = useRef<HTMLElement | null>(null);
  /** Where the dragged row would land: past every other row whose middle is above the pointer. */
  const placeAt = (y: number, from: number): number => {
    const rows =
      listRef.current?.querySelectorAll<HTMLElement>("[data-reorder-row]");
    let to = 0;
    for (const row of rows ?? []) {
      if (Number(row.dataset.reorderRow) === from) continue;
      const box = row.getBoundingClientRect();
      if (y > box.top + box.height / 2) to += 1;
    }
    return Math.min(to, count - 1);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= count || from === to) return;
    onMove(from, to);
  };
  return {
    listRef,
    /** The row being dragged, by its index in the list as it is. */
    dragging: drag?.from,
    /** The list's indices in the order to draw them: as it is, or as it would be while a row is dragged. */
    order: (): number[] => {
      const indices = Array.from({ length: count }, (_, index) => index);
      if (drag === undefined || drag.from === drag.to) return indices;
      indices.splice(drag.from, 1);
      indices.splice(drag.to, 0, drag.from);
      return indices;
    },
    grip: (index: number) => ({
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        move(index, index + (event.key === "ArrowUp" ? -1 : 1));
      },
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ from: index, to: index });
      },
      onPointerMove: (event: React.PointerEvent) => {
        if (drag === undefined) return;
        const to = placeAt(event.clientY, drag.from);
        if (to !== drag.to) setDrag({ ...drag, to });
      },
      onPointerUp: () => {
        if (drag !== undefined) move(drag.from, drag.to);
        setDrag(undefined);
      },
      onPointerCancel: () => setDrag(undefined),
    }),
  };
}

/** The handle that moves a row: drag it, or focus it and press the up and down arrows. */
export function ReorderGrip({
  reorder,
  index,
  name,
  className,
}: {
  reorder: Reorder;
  index: number;
  /** What the row is, for the label: "Move Codex". */
  name: string;
  className?: string;
}) {
  return (
    <Hint
      label="Drag to reorder"
      disabled={reorder.dragging !== undefined}
      render={
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Move ${name}: drag, or press the up and down arrows`}
          className={cn(
            "cursor-grab touch-none text-muted-foreground/60 hover:bg-transparent hover:text-muted-foreground active:translate-y-0 active:cursor-grabbing",
            className,
          )}
          {...reorder.grip(index)}
        />
      }
    >
      <GripVerticalIcon aria-hidden="true" className="size-3.5" />
    </Hint>
  );
}
