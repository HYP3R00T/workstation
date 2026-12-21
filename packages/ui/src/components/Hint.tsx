// The app's one hover label, for anything that isn't an IconButton: a word, a badge, a chip, a row, a hand-styled
// button. It replaces the browser's `title=` everywhere, so every hover looks, times and themes the same: the look
// lives in TooltipContent (ui/tooltip.tsx), and nowhere else. Give `render` to make that element the trigger, the
// way a `title` sat on it; without `render`, Hint wraps its children in an inline span. With no label it adds
// nothing, so a label that only sometimes exists needs no condition at the call site.
import type { ReactElement, ReactNode } from "react";
import { cloneElement } from "react";
import { Kbd } from "../ui/kbd.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";

export function Hint({
  label,
  shortcut,
  side = "top",
  render,
  disabled = false,
  children,
}: {
  /** What it says. Line breaks show as lines. Nothing at all when empty. */
  label: ReactNode;
  shortcut?: string | undefined;
  side?: "top" | "bottom" | "left" | "right";
  /** The element that shows the hint, children going inside it. Default: an inline span around the children. */
  render?: ReactElement;
  /** Keeps it shut, as while a menu it would cover is open. */
  disabled?: boolean;
  children?: ReactNode;
}) {
  if (
    label === undefined ||
    label === null ||
    label === false ||
    label === ""
  ) {
    if (render === undefined) return children;
    return children === undefined
      ? render
      : cloneElement(render, undefined, children);
  }
  return (
    <Tooltip disabled={disabled}>
      <TooltipTrigger
        render={render ?? <span className="inline-flex min-w-0" />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent
        side={side}
        className="flex items-center gap-2 whitespace-pre-line"
      >
        <span className="min-w-0 wrap-anywhere">{label}</span>
        {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
