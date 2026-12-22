// A project's repositories, and what is scheduled in it.

import type { ProjectRepositories, Workspace } from "@workstation/protocol";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Hint,
} from "@workstation/ui";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClockIcon,
  GitBranchIcon,
} from "lucide-react";
import { nextText } from "@/features/schedules/form.ts";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { Block } from "./Block.tsx";
import { inProject } from "./LatestResults.tsx";
import { ago } from "./ProjectBoard.tsx";

export function Repositories({
  projectId,
  now,
}: {
  projectId: string;
  now: number;
}) {
  const { value, failed } = useFetched<ProjectRepositories>(
    `/api/projects/${projectId}/repositories`,
    30_000,
  );
  const found = value?.repositories;
  const problem = failed ? "Core could not read the repositories." : undefined;
  return (
    <Block
      title="Repository"
      description="The branch, what is not committed yet, and the latest commits."
    >
      {problem !== undefined ? (
        <p className="text-sm text-destructive">{problem}</p>
      ) : found === undefined ? (
        <p className="text-sm text-muted-foreground">Reading…</p>
      ) : found.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <GitBranchIcon />
            </EmptyMedia>
            <EmptyTitle>No repository</EmptyTitle>
            <EmptyDescription>
              None of this project's folders is a git repository.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        found.map((repository) => (
          <div key={repository.folder} className="flex flex-col gap-2">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="flex items-center gap-1.5 font-medium">
                <GitBranchIcon className="size-4 text-muted-foreground" />
                {repository.branch ?? "Detached"}
              </span>
              {repository.ahead === 0 ? null : (
                <Hint
                  label={`${repository.ahead} commits not pushed`}
                  render={
                    <span className="flex items-center gap-0.5 text-xs text-muted-foreground" />
                  }
                >
                  <ArrowUpIcon className="size-3" />
                  {repository.ahead}
                </Hint>
              )}
              {repository.behind === 0 ? null : (
                <Hint
                  label={`${repository.behind} commits to pull`}
                  render={
                    <span className="flex items-center gap-0.5 text-xs text-muted-foreground" />
                  }
                >
                  <ArrowDownIcon className="size-3" />
                  {repository.behind}
                </Hint>
              )}
              <span className="text-xs text-muted-foreground">
                {repository.changes === 0
                  ? "Nothing uncommitted"
                  : `${repository.changes} ${repository.changes === 1 ? "file" : "files"} uncommitted`}
              </span>
              {found.length === 1 ? null : (
                <span className="truncate text-xs text-muted-foreground">
                  {repository.folder}
                </span>
              )}
            </p>
            <ul className="flex flex-col gap-1">
              {repository.commits.map((commit) => (
                <li
                  key={commit.hash}
                  className="flex items-baseline gap-2 text-xs"
                >
                  <code className="shrink-0 text-muted-foreground">
                    {commit.hash}
                  </code>
                  <span className="min-w-0 flex-1 truncate">
                    {commit.subject}
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {ago(commit.at, now)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </Block>
  );
}

export function ComingUp({
  workspace,
  projectId,
  now,
}: {
  workspace: Workspace;
  projectId: string;
  now: number;
}) {
  const store = useSchedules();
  const sections = new Set(
    workspace.sections
      .filter((section) => section.projectId === projectId)
      .map((section) => section.id),
  );
  const mine = (store.schedules ?? [])
    .filter((schedule) => inProject(schedule, workspace, sections))
    .sort(
      (a, b) =>
        (a.nextAt ?? Number.POSITIVE_INFINITY) -
        (b.nextAt ?? Number.POSITIVE_INFINITY),
    );
  return (
    <Block
      title="Coming up"
      description="Schedules that send work to this project."
    >
      {store.schedules === undefined ? (
        <p className="text-sm text-muted-foreground">Reading…</p>
      ) : mine.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <ClockIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing scheduled</EmptyTitle>
            <EmptyDescription>
              Schedules that send work to this project show here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1">
          {mine.map((schedule) => (
            <li key={schedule.id} className="flex items-baseline gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {schedule.title ?? schedule.prompt}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {nextText(schedule, now)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
