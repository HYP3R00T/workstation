// A delegated run's session, for a terminal: the command that opens it, with Copy, and Open in terminal when Core can
// launch one. Shown in the `delegate` tool call and in the Agents panel. An agent's session resumes once its run has
// ended; none of them attaches to a run still going, so Open waits for the end and Copy says so.
import type { DelegateCallRun, DelegateRunInfo } from "@workstation/protocol";
import { CheckIcon, CopyIcon, TerminalIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { call } from "@/lib/api.ts";

function Action({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation();
              onClick();
            }}
            className="text-muted-foreground transition-colors hover:text-foreground"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Copy and Open in terminal for one run. Nothing until the agent has reported its session. */
export function DelegateSessionActions({
  run,
  terminal,
  showCommand = false,
}: {
  run: DelegateRunInfo;
  terminal: boolean;
  /** Shows the command itself beside the icons. */
  showCommand?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string>();
  const command = run.terminalCommand;
  if (command === undefined) return null;
  const running = run.status === "running";
  return (
    <span className="flex min-w-0 items-center gap-1">
      {showCommand ? (
        <code className="min-w-0 truncate text-xs text-muted-foreground">
          {command}
        </code>
      ) : null}
      <Action
        label={
          copied
            ? "Copied"
            : running
              ? "Copy the command that opens this session in a terminal, once the run ends"
              : "Copy the command that opens this session in a terminal"
        }
        onClick={() =>
          void navigator.clipboard
            .writeText(command)
            .then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => undefined)
        }
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Action>
      {terminal ? (
        <Action
          label={
            problem ??
            (running
              ? "Opens in a terminal once the run ends"
              : "Open this session in a terminal")
          }
          disabled={running}
          onClick={() =>
            void call("POST", `/api/delegates/${run.id}/terminal`).then(
              setProblem,
            )
          }
        >
          <TerminalIcon />
        </Action>
      ) : null}
    </span>
  );
}

/** The run a `delegate` call started, found by its call ID; read again while it runs and when it ends. */
export function useDelegateRun(
  callId: string,
  running: boolean,
): DelegateCallRun | undefined {
  const [found, setFound] = useState<DelegateCallRun>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: running is the reason to read again
  useEffect(() => {
    let current = true;
    const read = () =>
      fetch(`/api/delegates/calls/${encodeURIComponent(callId)}`)
        .then((response) => (response.ok ? response.json() : undefined))
        .then((body: DelegateCallRun | undefined) => {
          if (current && body !== undefined) setFound(body);
        })
        .catch(() => undefined);
    void read();
    // While it runs, look again until the agent reports its session.
    const timer = running ? setInterval(read, 2000) : undefined;
    return () => {
      current = false;
      if (timer !== undefined) clearInterval(timer);
    };
  }, [callId, running]);
  return found;
}

/** The actions for a `delegate` call in the chat, found by its call ID; read again when the call ends. */
export function DelegateCallActions({
  callId,
  running,
}: {
  callId: string;
  running: boolean;
}) {
  const found = useDelegateRun(callId, running);
  if (found?.run === undefined) return null;
  return (
    <DelegateSessionActions
      run={found.run}
      terminal={found.terminal}
      showCommand
    />
  );
}
