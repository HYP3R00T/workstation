// Git as widgets: the person's commits per day across every project, their open pull requests and the issues assigned to
// them, or on a project's page what that project has; read by Core from git and the person's own `gh`. Nothing is made up while it loads or when a source is missing.
import type {
  StudioWebContext,
  StudioWidgetProps,
} from "@workstation/studio-api";
import { cn, Hint } from "@workstation/ui";
import {
  CircleDotIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

type GitActivity = {
  commits: number;
  additions: number;
  deletions: number;
  repositories: number;
  days: { date: string; commits: number }[];
  projects: { name: string; commits: number }[];
};

type GitHubItems = {
  items: {
    url: string;
    title: string;
    number: number;
    /** Absent where all are of one project. */
    repository?: string;
    kind?: "pull" | "issue";
    updatedAt: number;
    draft?: boolean;
  }[];
  problem?: string;
};

const EVERY_MS = 120_000;
let ctx: StudioWebContext;

/** What Workstation says at `path`, read again every two minutes while the page is in view. */
function useKept<T>(path: string): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      ctx.workstation.get<T>(path).then(
        (next) => live && setValue(next),
        () => {},
      );
    };
    read();
    const timer = setInterval(read, EVERY_MS);
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [path]);
  return value;
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** "3 weeks ago", "yesterday", "5 minutes ago": how long ago, in words. */
function longAgo(at: number, now: number): string {
  const seconds = Math.round((at - now) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps)
    if (Math.abs(seconds) >= size)
      return relative.format(Math.round(seconds / size), unit);
  return "just now";
}

const DAY_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});
const dateOf = (day: string) => new Date(`${day}T12:00:00`);
const count = new Intl.NumberFormat();

/** The owner's commits over the last fourteen days, a bar for each day. */
function Activity({ projectId }: StudioWidgetProps) {
  const value = useKept<GitActivity>(
    `/api/git/activity?days=14${projectId === undefined ? "" : `&project=${projectId}`}`,
  );
  const top = Math.max(1, ...(value?.days.map((day) => day.commits) ?? [1]));
  return (
    <>
      {value === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : value.repositories === 0 ? (
        <Quiet>No project is in git yet.</Quiet>
      ) : (
        <>
          <div className="flex flex-col gap-0.5">
            <Hint
              label={value.projects
                .map((item) => `${item.name}: ${count.format(item.commits)}`)
                .join("\n")}
              side="bottom"
              render={
                <button
                  type="button"
                  className="flex items-baseline gap-1.5 self-start rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <span className="text-2xl font-semibold tabular-nums">
                {count.format(value.commits)}
              </span>
              <span className="text-xs text-muted-foreground">
                {value.commits === 1 ? "commit" : "commits"} in 14 days
              </span>
            </Hint>
            <p className="text-xs tabular-nums">
              <span className="text-success">
                +{count.format(value.additions)}
              </span>{" "}
              <span className="text-destructive">
                −{count.format(value.deletions)}
              </span>
            </p>
          </div>
          <div className="mt-auto flex flex-col gap-1">
            <div
              role="img"
              aria-label={`Commits per day: ${value.days.map((day) => day.commits).join(", ")}`}
              className="flex h-14 items-end gap-1 border-border/70 border-b"
            >
              {value.days.map((day, index) => (
                <Hint
                  key={day.date}
                  label={`${DAY_FORMAT.format(dateOf(day.date))}: ${day.commits} ${day.commits === 1 ? "commit" : "commits"}`}
                  render={
                    <span
                      className={cn(
                        "min-h-px flex-1 rounded-t-sm",
                        day.commits === 0
                          ? "bg-transparent"
                          : index === value.days.length - 1
                            ? "bg-success"
                            : "bg-foreground/30",
                      )}
                      style={{ height: `${(day.commits / top) * 100}%` }}
                    />
                  }
                />
              ))}
            </div>
            <div className="flex justify-between text-[11px] text-muted-foreground">
              <span>
                {value.days[0] === undefined
                  ? ""
                  : DAY_FORMAT.format(dateOf(value.days[0].date))}
              </span>
              <span>Today</span>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** Open pull requests the owner wrote, or open issues assigned to them; on a project's page, all of that project. */
function GitHubList({
  kind,
  projectId,
}: { kind: "pulls" | "issues" } & StudioWidgetProps) {
  const value = useKept<GitHubItems>(
    projectId === undefined
      ? `/api/github/${kind}`
      : `/api/projects/${projectId}/github`,
  );
  const items = value?.items.filter(
    (item) => item.kind === undefined || kind === `${item.kind}s`,
  );
  const now = Date.now();
  return (
    <>
      {value === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : value.problem !== undefined ? (
        <Quiet>{value.problem}</Quiet>
      ) : items === undefined || items.length === 0 ? (
        <Quiet>
          {kind === "pulls"
            ? "No open pull requests."
            : projectId === undefined
              ? "No open issues assigned to you."
              : "No open issues."}
        </Quiet>
      ) : (
        <ul className="-mx-1 flex flex-col">
          {items.slice(0, 5).map((item) => (
            <li key={item.url}>
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-start gap-2 rounded-md px-1 py-1 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0"
              >
                {kind === "issues" ? (
                  <CircleDotIcon className="text-success" />
                ) : item.draft === true ? (
                  <GitPullRequestDraftIcon className="text-muted-foreground" />
                ) : (
                  <GitPullRequestIcon className="text-success" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {item.repository?.split("/").at(-1)} #{item.number} ·{" "}
                    {longAgo(item.updatedAt, now)}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function activate(context: StudioWebContext) {
  ctx = context;
  ctx.widgets.add("activity", Activity);
  ctx.widgets.add("pulls", (props) => <GitHubList kind="pulls" {...props} />);
  ctx.widgets.add("issues", (props) => <GitHubList kind="issues" {...props} />);
}
