// A project's open pull requests and issues on GitHub, read by Core with gh from the project folder's repository: each
// with its checks and whose turn it is, a link to it on GitHub, and Ask agent, which starts a conversation in the
// project about it. Details stay on GitHub; this is the list that says what needs attention.
import type {
  ProjectGitHub as GitHubList,
  ProjectGitHubItem,
} from "@workstation/protocol";
import {
  Badge,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  IconButton,
} from "@workstation/ui";
import {
  CircleDotIcon,
  ExternalLinkIcon,
  GitPullRequestIcon,
  MessageSquarePlusIcon,
  RefreshCwIcon,
} from "lucide-react";
import { agoPhrase } from "@/lib/ago.ts";
import { useFetched } from "@/lib/use-fetched.ts";

const CHECKS: Record<
  NonNullable<ProjectGitHubItem["checks"]>,
  { text: string; tone: "outline" | "destructive" | "secondary" }
> = {
  passing: { text: "Checks passing", tone: "outline" },
  failing: { text: "Checks failing", tone: "destructive" },
  pending: { text: "Checks running", tone: "secondary" },
};

const REVIEW: Record<NonNullable<ProjectGitHubItem["review"]>, string> = {
  review: "Waiting for review",
  changes: "Changes asked",
  approved: "Approved",
};

export function ProjectGitHub({
  projectId,
  onAsk,
}: {
  projectId: string;
  /** Starts a conversation in the project with this text. */
  onAsk: ((text: string) => void) | undefined;
}) {
  const { value, reload } = useFetched<GitHubList>(
    `/api/projects/${encodeURIComponent(projectId)}/github`,
  );
  if (value === undefined)
    return <p className="text-sm text-muted-foreground">Asking gh…</p>;
  if (value.problem !== undefined && value.items.length === 0)
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="flex-1">{value.problem}</span>
        <IconButton label="Look again" onClick={reload}>
          <RefreshCwIcon />
        </IconButton>
      </div>
    );
  if (value.items.length === 0)
    return (
      <Empty className="flex-none px-4 py-6">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
            <GitPullRequestIcon />
          </EmptyMedia>
          <EmptyTitle>Nothing open</EmptyTitle>
          <EmptyDescription>{`No open pull requests or issues on ${value.repository ?? "this repository"}.`}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  const now = Date.now();
  return (
    <ul aria-label="Pull requests and issues" className="flex flex-col">
      {value.items.map((item) => (
        <li
          key={`${item.kind}-${item.number}`}
          className="group/item flex min-h-10 items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/40"
        >
          {item.kind === "pull" ? (
            <GitPullRequestIcon className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <CircleDotIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="shrink-0 font-mono text-xs text-muted-foreground">
            #{item.number}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{item.title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {[
                item.draft === true ? "Draft" : undefined,
                item.author,
                `updated ${agoPhrase(item.updatedAt, now)}`,
                item.kind === "issue" && item.comments
                  ? `${item.comments} comments`
                  : undefined,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          {item.checks === undefined ? null : (
            <Badge variant={CHECKS[item.checks].tone}>
              {CHECKS[item.checks].text}
            </Badge>
          )}
          {item.review === undefined ? null : (
            <Badge variant="secondary">{REVIEW[item.review]}</Badge>
          )}
          {item.labels?.slice(0, 2).map((label) => (
            <Badge key={label} variant="secondary">
              {label}
            </Badge>
          ))}
          <IconButton
            label="Open on GitHub"
            onClick={() =>
              window.open(item.url, "_blank", "noopener,noreferrer")
            }
          >
            <ExternalLinkIcon />
          </IconButton>
          {onAsk === undefined ? null : (
            <IconButton
              label="Ask an agent about it"
              onClick={() =>
                onAsk(
                  `${item.kind === "pull" ? "Pull request" : "Issue"} #${item.number}: ${item.title}\n${item.url}\n\n`,
                )
              }
            >
              <MessageSquarePlusIcon />
            </IconButton>
          )}
        </li>
      ))}
    </ul>
  );
}
