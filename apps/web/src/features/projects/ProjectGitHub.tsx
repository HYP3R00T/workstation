// A project's open pull requests and issues on GitHub, read by Core with gh from the project folder's repository: each
// with its checks and whose turn it is, a link to it on GitHub, and Ask agent, which starts a conversation in the
// project about it. Details stay on GitHub; this is the list that says what needs attention.
import type {
  ProjectGitHub as GitHubList,
  ProjectGitHubItem,
} from "@workstation/protocol";
import { Chip, ControlButton, EmptyState } from "@workstation/ui";
import {
  CircleDotIcon,
  ExternalLinkIcon,
  GitPullRequestIcon,
  MessageSquarePlusIcon,
  RefreshCwIcon,
} from "lucide-react";
import { ago } from "@/features/projects/ProjectBoard.tsx";
import { useFetched } from "@/lib/use-fetched.ts";

const CHECKS: Record<
  NonNullable<ProjectGitHubItem["checks"]>,
  { text: string; tone: "accent" | "danger" | "muted" }
> = {
  passing: { text: "Checks passing", tone: "accent" },
  failing: { text: "Checks failing", tone: "danger" },
  pending: { text: "Checks running", tone: "muted" },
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
  onAsk: (text: string) => void;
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
        <ControlButton label="Look again" onClick={reload}>
          <RefreshCwIcon />
        </ControlButton>
      </div>
    );
  if (value.items.length === 0)
    return (
      <EmptyState
        size="tile"
        icon={<GitPullRequestIcon />}
        title="Nothing open"
        description={`No open pull requests or issues on ${value.repository ?? "this repository"}.`}
      />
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
                `updated ${ago(item.updatedAt, now)}`,
                item.kind === "issue" && item.comments
                  ? `${item.comments} comments`
                  : undefined,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          {item.checks === undefined ? null : (
            <Chip tone={CHECKS[item.checks].tone}>
              {CHECKS[item.checks].text}
            </Chip>
          )}
          {item.review === undefined ? null : (
            <Chip>{REVIEW[item.review]}</Chip>
          )}
          {item.labels?.slice(0, 2).map((label) => (
            <Chip key={label}>{label}</Chip>
          ))}
          <ControlButton
            label="Open on GitHub"
            onClick={() =>
              window.open(item.url, "_blank", "noopener,noreferrer")
            }
          >
            <ExternalLinkIcon />
          </ControlButton>
          <ControlButton
            label="Ask an agent about it"
            onClick={() =>
              onAsk(
                `${item.kind === "pull" ? "Pull request" : "Issue"} #${item.number}: ${item.title}\n${item.url}\n\n`,
              )
            }
          >
            <MessageSquarePlusIcon />
          </ControlButton>
        </li>
      ))}
    </ul>
  );
}
