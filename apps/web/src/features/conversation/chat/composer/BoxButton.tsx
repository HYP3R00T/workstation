// A round icon button in the message box.
import { cn, Hint, InputGroupButton } from "@workstation/ui";
import type { ReactNode } from "react";

/** A round icon button in the message box, named by its tooltip (with its key) and its aria-label. */
export function BoxButton({
  label,
  shortcut,
  primary = false,
  pressed,
  inset = false,
  submit = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  primary?: boolean;
  /** A toggle's state. */
  pressed?: boolean;
  /** Sits inside a padded track (the steer/queue toggle): 24px, so the track matches the 28px of every other control. */
  inset?: boolean;
  submit?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <Hint
      label={label}
      shortcut={shortcut}
      render={
        <InputGroupButton
          type={submit ? "submit" : "button"}
          variant={primary ? "default" : "ghost"}
          size="icon-xs"
          aria-label={label}
          {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
          disabled={disabled}
          {...(onClick === undefined ? {} : { onClick })}
          className={cn(
            inset ? "size-6 rounded-full" : "size-7 rounded-full",
            pressed === true && "bg-background text-foreground shadow-sm",
            pressed === false && "text-muted-foreground",
          )}
        />
      }
    >
      {children}
    </Hint>
  );
}
