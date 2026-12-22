// The line that says what came of an action (state/notice.ts), over the foot of the window.
import { Button, cn, IconButton } from "@workstation/ui";
import { XIcon } from "lucide-react";
import { notify, useNotice } from "@/state/notice.ts";

export function NoticeLine() {
  const notice = useNotice();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-10 z-50 flex justify-center px-4"
    >
      {notice === undefined ? null : (
        <div
          role={notice.isError === true ? "alert" : "status"}
          className="pointer-events-auto flex max-w-lg items-center gap-2 rounded-xl bg-popover py-1.5 pr-1.5 pl-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10"
        >
          <span
            className={cn(
              "line-clamp-3 min-w-0 break-words",
              notice.isError === true && "text-destructive",
            )}
          >
            {notice.text}
          </span>
          {notice.action === undefined ? null : (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                notify();
                notice.action?.run();
              }}
            >
              {notice.action.label}
            </Button>
          )}
          <IconButton label="Close" onClick={() => notify()}>
            <XIcon />
          </IconButton>
        </div>
      )}
    </div>
  );
}
