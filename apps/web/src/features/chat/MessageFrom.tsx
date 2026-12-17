// Who sent a message that is not the owner's own: a small chip above it with the sender's icon and name. The tooltip
// says what that means for the agent: a peer's request, never the owner's approval.
import type { Provenance } from "@workstation/protocol";
import {
  Badge,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workstation/ui";
import {
  BotIcon,
  CalendarClockIcon,
  CpuIcon,
  LayoutGridIcon,
} from "lucide-react";

const MEANING: Record<Provenance["trust"], string> = {
  owner: "Your message.",
  peer: "Another agent's request. The agent weighs it; it never counts as your approval.",
  system: "Sent by Workstation. It approves nothing new.",
};

/** The sender's name as the chip shows it. */
export function senderName(from: Provenance): string {
  const { source } = from;
  if (source.name !== undefined && source.name !== "") return source.name;
  if (source.kind === "agent")
    return source.conversationId === undefined
      ? "Agent"
      : `Agent ${source.conversationId}`;
  if (source.kind === "schedule") return "Schedule";
  if (source.kind === "studio") return "Studio";
  return "Workstation";
}

/** Nothing for the owner's own messages (or ones stored before Core kept a sender); a chip for anyone else's. */
export function MessageFrom({ from }: { from: Provenance | undefined }) {
  if (from === undefined || from.trust === "owner") return null;
  const Icon =
    from.source.kind === "agent"
      ? BotIcon
      : from.source.kind === "schedule"
        ? CalendarClockIcon
        : from.source.kind === "studio"
          ? LayoutGridIcon
          : CpuIcon;
  const name = senderName(from);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Badge
            variant="secondary"
            aria-label={`From ${name}`}
            className="max-w-60 text-muted-foreground"
          />
        }
      >
        <Icon data-icon="inline-start" />
        <span className="truncate">{name}</span>
      </TooltipTrigger>
      <TooltipContent side="top">{MEANING[from.trust]}</TooltipContent>
    </Tooltip>
  );
}
