// Work that repeats, and the offer to have something made of it. Yes starts a conversation with the message shown here.
import type { Proposal } from "@workstation/protocol";
import { Button, ErrorLine, StatusIcon, Textarea } from "@workstation/ui";
import { HammerIcon } from "lucide-react";
import { useState } from "react";
import { create } from "@/lib/api.ts";
import { useDraft } from "@/state/drafts/drafts.ts";
import { decideProposal } from "@/state/workspace/inbox.ts";

export function OfferCard({
  proposal,
  sectionId,
  onDone,
  onOpen,
}: {
  proposal: Proposal;
  /** Where it was asked for last: the new conversation starts there. */
  sectionId: string | undefined;
  onDone: () => void;
  onOpen: (conversationId: number) => void;
}) {
  const [text, setText, dropText] = useDraft(
    `offer:${proposal.id}`,
    proposal.offer ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const decide = async (decision: "approve" | "reject" | "never") => {
    setBusy(true);
    const refused = await decideProposal(proposal.id, decision);
    setBusy(false);
    setProblem(refused);
    if (refused !== undefined) return;
    dropText();
    onDone();
  };
  const make = async () => {
    setBusy(true);
    const made = await create("/api/conversations", {
      ...(sectionId === undefined ? {} : { sectionId }),
      message: { clientId: crypto.randomUUID(), text },
    });
    if ("error" in made) {
      setBusy(false);
      return setProblem(made.error);
    }
    await decide("approve");
    onOpen(made.id);
  };
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-4">
      <div className="flex items-center gap-2 text-sm">
        <StatusIcon status="waiting" />
        <span className="font-medium">{proposal.reason}</span>
      </div>
      <Textarea
        aria-label="What is asked for"
        value={text}
        rows={6}
        onChange={(event) => setText(event.target.value)}
      />
      <ErrorLine>{problem}</ErrorLine>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || text.trim() === ""}
          onClick={() => void make()}
        >
          <HammerIcon />
          Make it
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void decide("reject")}
        >
          Not now
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void decide("never")}
        >
          Don't offer this again
        </Button>
      </div>
    </div>
  );
}
