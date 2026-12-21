// The app's one icon-only button: a 28px square with a 16px icon, and a tooltip naming what it does and its key. The
// name is required and is also its screen-reader label. It fits five places: bars and headers, section headings, the
// end of a list row and the corner of a card (all `ghost`), and next to a field or control (`outline`). `danger` is for
// an action that removes something: quiet until the pointer is on it. `busy` spins the icon while its work runs.
// It can be a menu's or a popover's trigger: give it as that trigger's `render`.

import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { Hint } from "./Hint.tsx";

export function IconButton({
  label,
  shortcut,
  children,
  side = "top",
  variant = "ghost",
  danger = false,
  busy = false,
  className,
  ...props
}: Omit<
  ComponentProps<typeof Button>,
  "aria-label" | "size" | "variant" | "children"
> & {
  label: string;
  /** The key, already written for display. */
  shortcut?: string | undefined;
  side?: "top" | "bottom" | "left" | "right";
  /** `outline` beside a field or another control; `ghost` everywhere else. */
  variant?: "ghost" | "outline";
  /** For an action that removes or ends something. */
  danger?: boolean;
  /** Spins the icon while its work runs. */
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <Hint
      label={label}
      shortcut={shortcut}
      side={side}
      render={
        <Button
          variant={variant}
          size="icon-sm"
          aria-label={label}
          aria-busy={busy || undefined}
          className={cn(
            danger &&
              "text-muted-foreground hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20",
            busy && "[&_svg]:animate-spin",
            className,
          )}
          {...props}
        />
      }
    >
      {children}
    </Hint>
  );
}
