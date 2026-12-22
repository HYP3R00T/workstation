// One group of errors as one row: an icon for what kind it is, a short summary and a count, then Retry while it
// is the last thing in the conversation, copy the raw text, and a chevron that opens the raw text in a box of its own height.
// One that an answer followed is quiet: a muted line saying how many errors there were.

import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
  IconButton,
} from "@workstation/ui";
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  RotateCcwIcon,
  ServerCrashIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { useState } from "react";
import type { ErrorGroup, ErrorKind } from "./error-groups.ts";

const ICONS: Record<ErrorKind, typeof AlertTriangleIcon> = {
  "rate-limit": ClockIcon,
  overloaded: ClockIcon,
  server: ServerCrashIcon,
  auth: ShieldAlertIcon,
  other: AlertTriangleIcon,
};

export function ErrorGroupRow({
  group,
  quiet = false,
  onRetry,
}: {
  group: Pick<ErrorGroup, "kind" | "count" | "summary" | "text">;
  /** An answer came after it. */
  quiet?: boolean;
  /** Tries again; given only while the failure is the last thing in the conversation. */
  onRetry?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const Icon = ICONS[group.kind];
  const summary = quiet
    ? `${group.count} ${group.count === 1 ? "error" : "errors"}, then it answered`
    : group.summary;
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      role={quiet ? undefined : "alert"}
      className={cn(
        "rounded-md text-xs",
        quiet ? "text-muted-foreground" : "bg-destructive/10 text-destructive",
      )}
    >
      <div className="flex h-8 items-center gap-1 pr-1 pl-2">
        <CollapsibleTrigger
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-label={`${summary}: the raw error`}
        >
          <Icon className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">{summary}</span>
          {group.count > 1 && !quiet ? (
            <span className="shrink-0 rounded-full bg-destructive/15 px-1.5 tabular-nums">
              ×{group.count}
            </span>
          ) : null}
          <ChevronRightIcon className="size-3 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-90" />
        </CollapsibleTrigger>
        {onRetry === undefined || quiet ? null : (
          <Button
            variant="ghost"
            size="xs"
            onClick={onRetry}
            className="hover:bg-destructive/15 hover:text-destructive"
          >
            <RotateCcwIcon />
            Retry
          </Button>
        )}
        <IconButton
          label={copied ? "Copied" : "Copy the error"}
          onClick={() =>
            void navigator.clipboard
              .writeText(group.text)
              .then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
              .catch(() => undefined)
          }
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </IconButton>
      </div>
      <CollapsibleContent>
        <pre className="mx-2 mb-2 max-h-40 overflow-auto rounded-md bg-background/60 p-2 font-mono text-[11px] leading-snug break-words whitespace-pre-wrap text-foreground">
          {group.text}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}
