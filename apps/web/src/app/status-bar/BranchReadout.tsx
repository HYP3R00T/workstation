// The git branch of the folder that the conversation in view works in: its project's, or a worker's own worktree. Core
// is asked again every few seconds, since the branch may change in a terminal, an editor or by an agent. Without a
// project or a repository there is nothing. A press shows what the branch changes.
import type { CurrentBranch } from "@workstation/protocol";
import { cn, Hint } from "@workstation/ui";
import { GitBranchIcon, GitCommitHorizontalIcon } from "lucide-react";
import { useFetched } from "@/lib/use-fetched.ts";
import { askedBranch } from "@/state/conversations/changes.ts";
import { useShell } from "@/state/window/shell.ts";
import { ATHENA, talkInUse } from "@/state/window/tab-moves.ts";
import { useSpace } from "@/state/window/tabs.ts";
import { usedSide } from "@/state/window/used-side.ts";
import { SEGMENT } from "./Readout.tsx";

const EVERY_MS = 3000;

export function BranchReadout() {
  const { narrow, focus } = useShell();
  const side = usedSide.use();
  const place = useSpace();
  const project = place?.key === ATHENA ? undefined : place?.key;
  const talk =
    place === undefined || place.space.page !== undefined
      ? undefined
      : talkInUse(
          { ...place.space, right: place.space.right && !focus },
          narrow || place.space.studio !== undefined,
          side,
        );
  const id = talk?.type === "conversation" ? talk.of : undefined;
  const { value } = useFetched<CurrentBranch>(
    project === undefined
      ? undefined
      : id === undefined
        ? `/api/git/branch?project=${encodeURIComponent(project)}`
        : `/api/git/branch?conversation=${id}`,
    EVERY_MS,
  );
  const name = value?.branch ?? value?.commit;
  if (name === undefined) return null;
  const Icon =
    value?.branch === undefined ? GitCommitHorizontalIcon : GitBranchIcon;
  return (
    <Hint
      label={`${name}\n${value?.folder?.replace(/^\/home\/[^/]+/, "~")}`}
      render={
        id === undefined ? (
          <span className="flex min-w-0 items-center gap-1.5 px-1.5" />
        ) : (
          <button
            type="button"
            onClick={() => askedBranch.set(id)}
            className={cn(SEGMENT, "min-w-0 shrink")}
          />
        )
      }
    >
      <Icon
        className="size-3 shrink-0"
        aria-label={value?.branch === undefined ? "Commit" : "Branch"}
      />
      <span className="max-w-56 truncate">{name}</span>
    </Hint>
  );
}
