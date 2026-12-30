// The middle of the status bar: git, for the folder that the conversation in view works in, its project's or a worker's
// own worktree. The branch, what is not committed or pushed, and the branch's pull request, each only when there is one.
// Core is asked again every so often, since all of it may change in a terminal, an editor or by an agent. In a narrow
// window the branch stays longest. A press on the branch shows what it changes, one on the pull request opens it.
import type {
  BranchPull,
  BranchWork,
  CurrentBranch,
  GitHubItem,
} from "@workstation/protocol";
import { cn, Hint } from "@workstation/ui";
import {
  CheckIcon,
  CircleDashedIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  XIcon,
} from "lucide-react";
import { useFetched } from "@/lib/use-fetched.ts";
import { askedBranch } from "@/state/conversations/changes.ts";
import { useShell } from "@/state/window/shell.ts";
import { ATHENA, talkInUse } from "@/state/window/tab-moves.ts";
import { useSpace } from "@/state/window/tabs.ts";
import { usedSide } from "@/state/window/used-side.ts";
import type { Room } from "./middle.ts";
import { SEGMENT } from "./Readout.tsx";

const BRANCH_EVERY_MS = 3000;
/** This one looks at the files. */
const WORK_EVERY_MS = 10_000;
/** Core asks GitHub once a minute at most, however often it is asked. */
const PULL_EVERY_MS = 30_000;

/** The conversation in view, and what to ask Core about: it, or its project when it has not begun. */
function useAsked(): { id: number | undefined; query: string | undefined } {
  const { narrow, focus } = useShell();
  const side = usedSide.use();
  const place = useSpace();
  if (place === undefined || place.key === ATHENA)
    return { id: undefined, query: undefined };
  const { key, space } = place;
  const talk =
    space.page !== undefined
      ? undefined
      : talkInUse(
          { ...space, right: space.right && !focus },
          narrow || space.studio !== undefined,
          side,
        );
  return talk?.type === "conversation"
    ? { id: talk.of, query: `conversation=${talk.of}` }
    : { id: undefined, query: `project=${encodeURIComponent(key)}` };
}

export function GitGroup({ room }: { room: Room }) {
  const { id, query } = useAsked();
  const url = (what: string) =>
    query === undefined ? undefined : `/api/git/branch${what}?${query}`;
  const now = useFetched<CurrentBranch>(url(""), BRANCH_EVERY_MS).value;
  const name = now?.branch ?? now?.commit;
  // Both are read anew when another branch is checked out; until then they are about the one before.
  const work = useFetched<BranchWork>(url("/work"), WORK_EVERY_MS, name).value;
  const pull = useFetched<BranchPull>(url("/pull"), PULL_EVERY_MS, name).value;
  if (name === undefined) return null;
  return (
    <div
      className="@container absolute inset-y-0 flex items-center justify-center"
      style={room}
    >
      <Branch
        name={name}
        now={now}
        work={work?.branch === now?.branch ? work : undefined}
        onPress={id === undefined ? undefined : () => askedBranch.set(id)}
      />
      {pull?.pull === undefined || pull.branch !== now?.branch ? null : (
        <Pull pull={pull.pull} />
      )}
    </div>
  );
}

const counted = (count: number, what: string) =>
  `${count} ${what}${count === 1 ? "" : "s"}`;

function Branch({
  name,
  now,
  work,
  onPress,
}: {
  name: string;
  now: CurrentBranch | undefined;
  work: BranchWork | undefined;
  onPress: (() => void) | undefined;
}) {
  const { changes = 0, ahead = 0, behind = 0, upstream } = work ?? {};
  const detached = now?.branch === undefined;
  const Icon = detached ? GitCommitHorizontalIcon : GitBranchIcon;
  return (
    <Hint
      label={[
        name,
        now?.folder?.replace(/^\/home\/[^/]+/, "~"),
        changes > 0 && `${counted(changes, "file")} not committed`,
        ahead > 0 && `${counted(ahead, "commit")} not pushed to ${upstream}`,
        behind > 0 && `${counted(behind, "commit")} behind ${upstream}`,
      ]
        .filter(Boolean)
        .join("\n")}
      render={
        onPress === undefined ? (
          <span className="flex min-w-0 items-center gap-1.5 px-1.5 tabular-nums" />
        ) : (
          <button
            type="button"
            onClick={onPress}
            className={cn(SEGMENT, "min-w-0 shrink")}
          />
        )
      }
    >
      <Icon
        className="size-3 shrink-0"
        aria-label={detached ? "Commit" : "Branch"}
      />
      <span className="max-w-56 truncate">{name}</span>
      {changes === 0 && ahead === 0 && behind === 0 ? null : (
        <span className="hidden shrink-0 items-center gap-1.5 @xs:flex">
          {changes === 0 ? null : <span>{changes} changed</span>}
          {ahead === 0 ? null : <span>↑{ahead}</span>}
          {behind === 0 ? null : <span>↓{behind}</span>}
        </span>
      )}
    </Hint>
  );
}

const CHECKS = {
  passing: { text: "Checks passed", icon: CheckIcon, tone: "text-success" },
  failing: { text: "Checks failed", icon: XIcon, tone: "text-destructive" },
  pending: { text: "Checks running", icon: CircleDashedIcon, tone: "" },
};

function Pull({ pull }: { pull: GitHubItem }) {
  const checks = pull.checks === undefined ? undefined : CHECKS[pull.checks];
  const Icon =
    pull.draft === true ? GitPullRequestDraftIcon : GitPullRequestIcon;
  return (
    <Hint
      label={[pull.title, checks?.text].filter(Boolean).join("\n")}
      render={
        <a
          href={pull.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(SEGMENT, "hidden @md:flex")}
        />
      }
    >
      <Icon
        className="size-3"
        aria-label={pull.draft === true ? "Draft pull request" : "Pull request"}
      />
      {pull.number}
      {checks === undefined ? null : (
        <checks.icon
          className={cn("size-3", checks.tone)}
          aria-label={checks.text}
        />
      )}
    </Hint>
  );
}
