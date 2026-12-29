// One group of errors as one row: an icon for what kind it is, a short summary and a count, then Retry while it
// is the last thing in the conversation, copy the raw text, and a chevron that opens the raw text in a box of its own height.
// One that an answer followed is quiet: a muted line saying how many errors there were.

import type { FailureKind } from "@workstation/protocol";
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
  BoxIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  CoinsIcon,
  CopyIcon,
  KeyRoundIcon,
  RotateCcwIcon,
  ScrollTextIcon,
  ServerCrashIcon,
  ShieldAlertIcon,
  WifiOffIcon,
} from "lucide-react";
import { useState } from "react";
import { useShell } from "@/state/window/shell.ts";
import type { ErrorGroup } from "./error-groups.ts";

const ICONS: Record<FailureKind, typeof AlertTriangleIcon> = {
  "sign-in": ShieldAlertIcon,
  limit: ClockIcon,
  credit: CoinsIcon,
  busy: ClockIcon,
  "too-long": ScrollTextIcon,
  network: WifiOffIcon,
  server: ServerCrashIcon,
  model: BoxIcon,
  unknown: AlertTriangleIcon,
};

export function ErrorGroupRow({
  group,
  quiet = false,
  onRetry,
}: {
  group: Pick<ErrorGroup, "kind" | "count" | "title" | "next" | "text">;
  /** An answer came after it. */
  quiet?: boolean;
  /** Tries again; given only while the failure is the last thing in the conversation. */
  onRetry?: (() => void) | undefined;
}) {
  const shell = useShell();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const Icon = ICONS[group.kind];
  const summary = quiet
    ? `${group.count} ${group.count === 1 ? "error" : "errors"}, then it answered`
    : group.next === undefined
      ? group.title
      : `${group.title}. ${group.next}`;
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
        {group.kind !== "sign-in" || quiet ? null : (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => shell.openPreferences("providers")}
            className="hover:bg-destructive/15 hover:text-destructive"
          >
            <KeyRoundIcon />
            Sign in
          </Button>
        )}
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

/** A limit that ended an answer, once the conversation went on: when it was, and nothing to do about it. */
export function PassedLimit({ text }: { text: string }) {
  const until = /\bresets (?:at )?([^(·.]+)/i.exec(text)?.[1]?.trim();
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <ClockIcon className="size-4 shrink-0" />
      Paused by the account's limit
      {until === undefined ? "" : ` until ${until}`}
    </p>
  );
}
