// The app's one hover label, for anything that isn't an IconButton: a word, a badge, a chip, a row, a hand-styled
// button. It replaces the browser's `title=` everywhere, so every hover looks, times and themes the same: the look
// lives in TooltipContent (ui/tooltip.tsx), and nowhere else. Give `render` to make that element the trigger, the
// way a `title` sat on it; without `render`, Hint wraps its children in an inline span. With no label it adds
// nothing, so a label that only sometimes exists needs no condition at the call site.
//
// The rule for having one: it names an icon that has no word, gives a shortcut, or adds a fact that is not on screen.
// Never repeat the text it sits on. A text that may be cut short takes `whenCut`: the whole of it shows on hover only
// while it does not fit. Without a hint, an icon still needs its `aria-label`.
//
// It can be a menu's or a popover's trigger: give it as that trigger's `render`. What the trigger adds (its click, its
// keys, its ref) goes on to the element.
import { mergeProps } from "@base-ui/react/merge-props";
import type { HTMLAttributes, ReactElement, ReactNode, Ref } from "react";
import { cloneElement } from "react";
import { Kbd } from "../ui/kbd.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";

export function Hint({
  label,
  shortcut,
  side = "top",
  render,
  disabled = false,
  whenCut = false,
  children,
  ...props
}: Omit<HTMLAttributes<HTMLElement>, "children"> & {
  ref?: Ref<HTMLElement>;
  /** What it says. Line breaks show as lines. Nothing at all when empty. */
  label: ReactNode;
  shortcut?: string | undefined;
  side?: "top" | "bottom" | "left" | "right";
  /** The element that shows the hint, children going inside it. Default: an inline span around the children. */
  render?: ReactElement;
  /** Keeps it shut, as while a menu it would cover is open. */
  disabled?: boolean;
  /** Shows only while the text it sits on does not fit, for a label that is that same text. */
  whenCut?: boolean;
  children?: ReactNode;
}) {
  const element =
    render === undefined
      ? undefined
      : cloneElement(render, mergeProps(props, render.props as object));
  if (
    label === undefined ||
    label === null ||
    label === false ||
    label === ""
  ) {
    if (element === undefined) return children;
    return children === undefined
      ? element
      : cloneElement(element, undefined, children);
  }
  return (
    <Tooltip
      disabled={disabled}
      onOpenChange={(open, details) => {
        if (open && whenCut && !isCut(details.trigger)) details.cancel();
      }}
    >
      <TooltipTrigger
        render={
          element ?? (
            <span
              {...mergeProps(props, { className: "inline-flex min-w-0" })}
            />
          )
        }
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

/** Whether an element, or something in it, holds more text than it shows. A 1px one is for screen readers only. */
function isCut(element: Element | undefined): boolean {
  return (
    element !== undefined &&
    [element, ...element.querySelectorAll("*")].some(
      (item) => item.clientWidth > 1 && item.scrollWidth > item.clientWidth,
    )
  );
}
