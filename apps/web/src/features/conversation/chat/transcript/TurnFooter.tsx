// Under an answer: the model that wrote it and what it spent. What can be done with it is at the right, seen when the
// pointer or the keyboard is on the answer, and always on a touch screen.
import { IconButton, MessageFooter } from "@workstation/ui";
import {
  ChartGanttIcon,
  CheckIcon,
  CopyIcon,
  GitBranchIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ModelLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { ReadAloud } from "@/features/conversation/media/ReadAloud.tsx";
import { compactTokens } from "@/state/core/machine.ts";
import { askedTrace } from "@/state/window/trace.ts";
import type { Named } from "./ModelLine.tsx";

export function TurnFooter({
  conversationId,
  entry,
  model,
  tokens,
  words,
  onBranch,
}: {
  conversationId: number | undefined;
  /** Its last item. */
  entry: number;
  model: Named | undefined;
  tokens: number;
  /** What it says, to copy and to read aloud. */
  words: string;
  onBranch?: () => void;
}) {
  return (
    <MessageFooter className="-mt-1 min-h-8 gap-4 px-0 text-[13px] font-normal">
      {model === undefined ? null : (
        <span className="flex min-w-0 items-center gap-1.5">
          <ModelLogo
            provider={model.model.provider}
            providerName={model.providerName}
            modelId={model.model.modelId}
            className="size-3.5"
          />
          <span className="truncate">{model.name}</span>
        </span>
      )}
      {tokens === 0 ? null : (
        <span className="shrink-0 tabular-nums">
          {compactTokens(tokens)} tokens
        </span>
      )}
      <span className="-mr-1.5 ml-auto flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/turn:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
        {words === "" ? null : (
          <>
            <CopyAction text={words} />
            <ReadAloud text={words} />
          </>
        )}
        {conversationId === undefined ? null : (
          <IconButton
            className="text-muted-foreground"
            label="Steps, times and tokens"
            onClick={() => askedTrace.set({ conversationId, entry })}
          >
            <ChartGanttIcon />
          </IconButton>
        )}
        {onBranch === undefined ? null : (
          <IconButton
            className="text-muted-foreground"
            label="Branch in a new conversation"
            onClick={onBranch}
          >
            <GitBranchIcon />
          </IconButton>
        )}
      </span>
    </MessageFooter>
  );
}

export function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      className="text-muted-foreground"
      label={copied ? "Copied" : "Copy"}
      onClick={() =>
        void navigator.clipboard
          .writeText(text)
          .then(() => setCopied(true))
          .catch(() => undefined)
      }
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </IconButton>
  );
}
