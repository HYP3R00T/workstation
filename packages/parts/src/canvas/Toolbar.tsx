// The canvas's tools, at its lower edge: each has a key.
import {
  cn,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import {
  CircleIcon,
  EraserIcon,
  HandIcon,
  MousePointer2Icon,
  MoveUpRightIcon,
  PencilIcon,
  Redo2Icon,
  SquareIcon,
  StickyNoteIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { TINTS, type Tint, tintColor, tintName } from "../tint.ts";

export const TOOLS = [
  { id: "select", key: "v", label: "Select", icon: MousePointer2Icon },
  { id: "hand", key: "h", label: "Move over it", icon: HandIcon },
  { id: "pen", key: "p", label: "Draw", icon: PencilIcon },
  { id: "note", key: "n", label: "Note", icon: StickyNoteIcon },
  { id: "box", key: "b", label: "Box", icon: SquareIcon },
  { id: "ellipse", key: "o", label: "Circle", icon: CircleIcon },
  { id: "arrow", key: "a", label: "Arrow", icon: MoveUpRightIcon },
  { id: "eraser", key: "e", label: "Erase", icon: EraserIcon },
] as const;
export type Tool = (typeof TOOLS)[number]["id"];

export function Toolbar({
  tool,
  onTool,
  color,
  onColor,
  onUndo,
  onRedo,
  onDelete,
}: {
  tool: Tool;
  onTool(tool: Tool): void;
  color: Tint | undefined;
  onColor(color: Tint | undefined): void;
  /** Absent when there is nothing to take back, to do again, or to delete. */
  onUndo: (() => void) | undefined;
  onRedo: (() => void) | undefined;
  onDelete: (() => void) | undefined;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Tools"
      className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-xl bg-popover p-1 shadow-md ring-1 ring-foreground/10"
    >
      {TOOLS.map(({ id, key, label: name, icon: Icon }) => (
        <IconButton
          key={id}
          label={name}
          shortcut={key.toUpperCase()}
          aria-pressed={tool === id}
          className={cn(
            tool === id &&
              "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground dark:hover:bg-primary",
          )}
          onClick={() => onTool(id)}
        >
          <Icon />
        </IconButton>
      ))}
      <Colors color={color} onChange={onColor} />
      <IconButton
        label="Undo"
        shortcut="Ctrl+Z"
        disabled={onUndo === undefined}
        onClick={onUndo}
      >
        <Undo2Icon />
      </IconButton>
      <IconButton
        label="Redo"
        shortcut="Ctrl+Shift+Z"
        disabled={onRedo === undefined}
        onClick={onRedo}
      >
        <Redo2Icon />
      </IconButton>
      <IconButton
        label="Delete"
        danger
        disabled={onDelete === undefined}
        onClick={onDelete}
      >
        <Trash2Icon />
      </IconButton>
    </div>
  );
}

function Colors({
  color,
  onChange,
}: {
  color: Tint | undefined;
  onChange(color: Tint | undefined): void;
}) {
  const dot = (tint: Tint | undefined) => (
    <span
      className="size-4 rounded-full"
      style={{
        background: tint === undefined ? "var(--foreground)" : tintColor(tint),
      }}
    />
  );
  return (
    <Popover>
      <PopoverTrigger render={<IconButton label="Color" />}>
        {dot(color)}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-auto flex-row gap-0.5 p-1">
        {[undefined, ...TINTS].map((tint) => (
          <IconButton
            key={tint ?? 0}
            label={tint === undefined ? "Plain" : tintName(tint)}
            aria-pressed={tint === color}
            className={cn(tint === color && "bg-muted")}
            onClick={() => onChange(tint)}
          >
            {dot(tint)}
          </IconButton>
        ))}
      </PopoverContent>
    </Popover>
  );
}
