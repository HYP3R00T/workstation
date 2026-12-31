// The card on Home of what needs the person: a question is answered in its row, a longer one and a decision open under it,
// and the rest have one button that goes to where the work is.
import type { AskAnswer, Workspace } from "@workstation/protocol";
import { Button, cn, ErrorLine, IconButton } from "@workstation/ui";
import { ExternalLinkIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Avatar } from "@/components/faces/Avatar.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import {
  ProposalCard,
  Question,
  SpendingCard,
} from "@/features/pages/inbox/entry-cards.tsx";
import type { Entry } from "@/features/pages/inbox/inbox-entries.ts";
import { OfferCard } from "@/features/pages/inbox/OfferCard.tsx";
import { useNow } from "@/lib/use-now.ts";
import { useAsk } from "@/state/window/ask.ts";
import { openConversation } from "@/state/window/tabs.ts";
import { markInboxRead } from "@/state/workspace/inbox.ts";
import { notToday } from "@/state/workspace/not-today.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import { HomeCard } from "./HomeCard.tsx";
import type { Need } from "./needs.ts";

/** How many it names before the rest wait behind a button. */
const MOST = 6;

export function NeedsYou({
  workspace,
  needs,
  menu,
}: {
  workspace: Workspace;
  needs: readonly Need[];
  /** Home's settings, at the end of the title. */
  menu: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string>();
  const shown = all ? needs : needs.slice(0, MOST);
  return (
    <HomeCard title="Needs you" aside={menu}>
      {needs.length === 0 ? (
        <p className="px-2.5 pb-2 text-sm text-muted-foreground">All done.</p>
      ) : (
        <ul>
          {shown.map((need) => (
            <NeedRow
              key={need.key}
              need={need}
              workspace={workspace}
              open={open === need.key}
              onOpen={(on) => setOpen(on ? need.key : undefined)}
            />
          ))}
        </ul>
      )}
      {shown.length === needs.length ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="ml-8 text-muted-foreground"
          onClick={() => setAll(true)}
        >
          {needs.length - shown.length} more
        </Button>
      )}
    </HomeCard>
  );
}

function NeedRow({
  need,
  workspace,
  open,
  onOpen,
}: {
  need: Need;
  workspace: Workspace;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const ask = useAsk(workspace);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { entry, quick, action, url, project } = need;
  const answer = async (value: AskAnswer["value"]) => {
    if (quick === undefined) return;
    setBusy(true);
    const { conversationId, callId } = quick.info;
    setProblem(
      await workspaceApi.answerQuestion(conversationId, callId, {
        outcome: "answered",
        value,
      }),
    );
    setBusy(false);
  };
  const act = () => {
    if (action?.ask !== undefined) void ask(action.ask);
    else if (action?.conversation !== undefined)
      openConversation(action.conversation);
  };
  const words = (
    <>
      <span className="block break-words text-foreground">{need.title}</span>
      {need.fact === undefined || open ? null : (
        <span className="line-clamp-2 break-words text-xs text-muted-foreground">
          {need.fact}
        </span>
      )}
    </>
  );
  return (
    <li className="group/need rounded-lg px-2.5 py-2 text-sm hover:bg-foreground/4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">
          {project === undefined ? (
            <Avatar
              avatar={workspace.profile.avatar}
              color={workspace.profile.color}
              className="size-4"
            />
          ) : (
            <ProjectIcon
              icon={project.icon}
              color={project.color}
              project={project.id}
              className="size-4"
            />
          )}
        </span>
        <div className="min-w-0 flex-1">
          {entry === undefined ? (
            words
          ) : (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => onOpen(!open)}
              className="block w-full rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {words}
            </button>
          )}
          {quick === undefined || open ? null : (
            <div className="flex flex-wrap gap-2 pt-2">
              {quick.options.map(({ label, value }) => (
                <Button
                  key={label}
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  className="h-auto min-h-7 max-w-full whitespace-normal text-left"
                  onClick={() => void answer(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          <ErrorLine className="mt-1">{problem}</ErrorLine>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            label="Not today"
            className={cn(
              "opacity-0 group-hover/need:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
            )}
            onClick={() => notToday(need.key)}
          >
            <XIcon />
          </IconButton>
          {url === undefined ? null : (
            <IconButton
              label="Open on GitHub"
              onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
            >
              <ExternalLinkIcon />
            </IconButton>
          )}
          {action !== undefined ? (
            <Button variant="secondary" size="sm" onClick={act}>
              {action.label}
            </Button>
          ) : entry !== undefined && quick === undefined && !open ? (
            <Button variant="secondary" size="sm" onClick={() => onOpen(true)}>
              {entry.kind === "question" ? "Answer" : "Decide"}
            </Button>
          ) : null}
        </div>
      </div>
      {open && entry !== undefined ? (
        <div className="pt-2 pl-7">
          <InPlace
            entry={entry}
            workspace={workspace}
            onDone={() => onOpen(false)}
          />
        </div>
      ) : null}
    </li>
  );
}

/** The whole question or decision, as the Inbox shows it. */
function InPlace({
  entry,
  workspace,
  onDone,
}: {
  entry: Entry;
  workspace: Workspace;
  onDone: () => void;
}) {
  const now = useNow(30_000);
  const { proposal, spending } = entry;
  const done = () => {
    if (entry.item !== undefined) void markInboxRead({ ids: [entry.item.id] });
    onDone();
  };
  if (spending !== undefined)
    return (
      <SpendingCard
        wait={spending}
        workspace={workspace}
        onOpen={openConversation}
      />
    );
  if (proposal?.offer !== undefined)
    return (
      <OfferCard
        proposal={proposal}
        sectionId={
          workspace.conversations.find(({ id }) => id === entry.conversationId)
            ?.sectionId
        }
        onDone={done}
        onOpen={openConversation}
      />
    );
  if (proposal !== undefined)
    return <ProposalCard proposal={proposal} now={now} onDone={done} />;
  return <Question entry={entry} now={now} onDone={done} />;
}
