// The repository of the conversation's folder.

import type {
  ProjectRepositories,
  RepositorySummary,
} from "@workstation/protocol";
import { useFetched } from "@/lib/use-fetched.ts";
import { Quiet } from "./toolbox-parts.tsx";

/** The project's first repository: its branch, how far ahead, and what is uncommitted. */
export function useRepository(projectId: string | undefined) {
  return useFetched<ProjectRepositories>(
    projectId === undefined
      ? undefined
      : `/api/projects/${projectId}/repositories`,
  ).value?.repositories[0];
}

export function GitView({
  repository,
}: {
  repository: RepositorySummary | undefined;
}) {
  if (repository === undefined) return <Quiet>Not a git repository.</Quiet>;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-xs text-muted-foreground">
        {repository.branch ?? "detached"}
        {repository.upstream === undefined ? "" : ` → ${repository.upstream}`} ·{" "}
        {repository.ahead} ahead · {repository.behind} behind ·{" "}
        {repository.changes === 0
          ? "nothing uncommitted"
          : `${repository.changes} uncommitted`}
      </p>
      <ul className="flex flex-col gap-1">
        {repository.commits.map((commit) => (
          <li key={commit.hash} className="flex items-baseline gap-2 text-xs">
            <code className="shrink-0 text-muted-foreground">
              {commit.hash.slice(0, 7)}
            </code>
            <span className="min-w-0 flex-1 truncate">{commit.subject}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
