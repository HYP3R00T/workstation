// Unified modal dialog layout: consistent header, scrollable body, sticky footer, and inline error slot.
import type { FormEvent, ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";

export type DialogShellSize = "sm" | "md" | "lg" | "xl";

/**
 * Standard modal dialog shell so every dialog shares identical padding, header/footer rhythm,
 * Cancel (ghost) + Primary/Destructive action placement, and error feedback.
 */
export function DialogShell({
  open,
  onClose,
  onCancel = onClose,
  title,
  description,
  size = "md",
  submitLabel = "Save",
  cancelLabel = "Cancel",
  destructive = false,
  submitDisabled = false,
  busy = false,
  error,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The Cancel button, where it does more than close, such as forgetting what was typed. */
  onCancel?: () => void;
  title: string;
  description?: string;
  size?: DialogShellSize;
  submitLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  submitDisabled?: boolean;
  busy?: boolean;
  error?: string;
  onSubmit?: () => void | Promise<void>;
  children?: ReactNode;
}) {
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    // A dialog opened from another is inside its form for React, which would submit that one too.
    event.stopPropagation();
    void onSubmit?.();
  };

  const content = (
    <>
      <DialogHeader className="px-5 pt-5 pb-3">
        <DialogTitle>{title}</DialogTitle>
        {description === undefined ? null : (
          <DialogDescription>{description}</DialogDescription>
        )}
      </DialogHeader>
      {children === undefined ? null : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-2">
          {children}
        </div>
      )}
      <DialogFooter className="m-0 items-center border-t border-border/50 px-5 py-3 sm:justify-end">
        {error === undefined ? null : (
          <p role="alert" className="mr-auto text-xs text-destructive">
            {error}
          </p>
        )}
        <Button type="button" variant="ghost" onClick={onCancel}>
          {cancelLabel}
        </Button>
        {onSubmit === undefined ? null : (
          <Button
            type="submit"
            variant={destructive ? "destructive" : "default"}
            disabled={busy || submitDisabled}
          >
            {submitLabel}
          </Button>
        )}
      </DialogFooter>
    </>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size={size} className="gap-0 p-0">
        {onSubmit === undefined ? (
          <div className="flex max-h-[calc(100dvh-3rem)] min-w-0 flex-col">
            {content}
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex max-h-[calc(100dvh-3rem)] min-w-0 flex-col"
          >
            {content}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
