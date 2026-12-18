// Git on Home: the owner's commits per day across every project, their open pull requests and the issues assigned to
// them (read with their own `gh`), and the branch picker the composer shows once a project in git is picked. Every
// figure comes from Core reading git or GitHub; nothing is made up while it loads or when a source is missing.
import type {
  GitActivity,
  GitBranch,
  GitHubItems,
  ProjectBranches,
} from "@workstation/protocol";
import {
  Button,
  cn,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleDotIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Card, Quiet } from "./card.tsx";

/** `url`'s JSON, read now and again every `every` ms while shown; `reload` reads it at once. */
function useFetched<T>(
  url: string | undefined,
  every: number,
): { value: T | undefined; reload: () => void } {
  const [state, setState] = useState<{ url: string; value: T }>();
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick asks for a fresh read.
  useEffect(() => {
    if (url === undefined) return;
    let live = true;
    const read = async () => {
      if (document.visibilityState !== "visible") return;
      const response = await fetch(url).catch(() => undefined);
      if (response?.ok !== true || !live) return;
      const value = (await response.json()) as T;
      if (live) setState({ url, value });
    };
    void read();
    const timer = setInterval(() => void read(), every);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [url, every, tick]);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  return {
    value: state !== undefined && state.url === url ? state.value : undefined,
    reload,
  };
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** "3 weeks ago", "yesterday", "5 minutes ago": how long ago, in words. */
export function longAgo(at: number, now: number): string {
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
export function GitActivityCard() {
  const { value } = useFetched<GitActivity>(
    "/api/git/activity?days=14",
    120_000,
  );
  const top = Math.max(1, ...(value?.days.map((day) => day.commits) ?? [1]));
  return (
    <Card icon={<GitCommitHorizontalIcon />} title="Git activity">
      {value === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : value.repositories === 0 ? (
        <Quiet>No project is in git yet.</Quiet>
      ) : (
        <>
          <div className="flex flex-col gap-0.5">
            <p className="flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold tabular-nums">
                {count.format(value.commits)}
              </span>
              <span className="text-xs text-muted-foreground">
                {value.commits === 1 ? "commit" : "commits"}
              </span>
            </p>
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
                <span
                  key={day.date}
                  title={`${DAY_FORMAT.format(dateOf(day.date))}: ${day.commits} ${day.commits === 1 ? "commit" : "commits"}`}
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
    </Card>
  );
}

/** Open pull requests the owner wrote, or open issues assigned to them. */
export function GitHubCard({ kind }: { kind: "pulls" | "issues" }) {
  const { value } = useFetched<GitHubItems>(`/api/github/${kind}`, 120_000);
  const now = Date.now();
  return (
    <Card
      icon={kind === "pulls" ? <GitPullRequestIcon /> : <CircleDotIcon />}
      title={kind === "pulls" ? "Pull requests" : "Issues"}
    >
      {value === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : value.problem !== undefined ? (
        <Quiet>{value.problem}</Quiet>
      ) : value.items.length === 0 ? (
        <Quiet>
          {kind === "pulls"
            ? "No open pull requests."
            : "No open issues assigned to you."}
        </Quiet>
      ) : (
        <ul className="-mx-1 flex flex-col">
          {value.items.slice(0, 5).map((item) => (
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
                    {item.repository.split("/").at(-1)} #{item.number} ·{" "}
                    {longAgo(item.updatedAt, now)}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The composer's branch picker for a project in git: the branch its folder is on, and any other to switch to. */
export function BranchPicker({ projectId }: { projectId: string }) {
  const url = `/api/projects/${projectId}/branches`;
  const { value, reload } = useFetched<ProjectBranches>(url, 60_000);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [shut, setShut] = useState<Set<"local" | "remote">>(new Set());
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  if (value === undefined) return null;
  const now = Date.now();
  const needle = filter.trim().toLowerCase();
  const matching = (list: GitBranch[]) =>
    list.filter((branch) => branch.name.toLowerCase().includes(needle));
  const choose = async (name: string) => {
    if (name === value.current || busy !== undefined) return;
    setBusy(name);
    setProblem(undefined);
    const response = await fetch(`${url}/switch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => undefined);
    setBusy(undefined);
    if (response?.ok === true) {
      reload();
      setOpen(false);
      return;
    }
    const body = (await response?.json().catch(() => undefined)) as
      | { error?: string }
      | undefined;
    setProblem(body?.error ?? "Core could not switch the branch.");
  };
  const group = (id: "local" | "remote", label: string, list: GitBranch[]) => {
    const rows = matching(list);
    const closed = shut.has(id) && needle === "";
    return (
      <div className="flex flex-col">
        <button
          type="button"
          aria-expanded={!closed}
          onClick={() => {
            const next = new Set(shut);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            setShut(next);
          }}
          className="flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {closed ? (
            <ChevronRightIcon className="size-3" />
          ) : (
            <ChevronDownIcon className="size-3" />
          )}
          {label}
          <span className="font-normal">({rows.length})</span>
        </button>
        {closed
          ? null
          : rows.map((branch) => {
              const current = branch.name === value.current;
              return (
                <button
                  key={branch.name}
                  type="button"
                  title={branch.name}
                  disabled={busy !== undefined}
                  onClick={() => void choose(branch.name)}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                    current && "bg-accent/60 font-medium",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{branch.name}</span>
                  <span className="shrink-0 text-xs font-normal text-muted-foreground">
                    {busy === branch.name
                      ? "Switching…"
                      : longAgo(branch.at, now)}
                  </span>
                  {current ? (
                    <CheckIcon className="size-3.5 shrink-0 text-success" />
                  ) : null}
                </button>
              );
            })}
      </div>
    );
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setFilter("");
          setProblem(undefined);
          reload();
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="max-w-48 font-normal"
            aria-label={`Branch: ${value.current ?? "detached"}`}
          />
        }
      >
        <GitBranchIcon />
        <span className="truncate">{value.current ?? "detached"}</span>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        className="w-80 gap-0 p-1"
      >
        <Input
          autoFocus
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter branches…"
          aria-label="Filter branches"
          className="mb-1 h-8 border-0 bg-transparent shadow-none focus-visible:ring-0"
        />
        <div className="flex max-h-80 flex-col overflow-y-auto">
          {group("local", "Local", value.local)}
          {value.remote.length === 0
            ? null
            : group("remote", "Remote", value.remote)}
        </div>
        {problem !== undefined ? (
          <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
            {problem}
          </p>
        ) : value.changes > 0 ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            {value.changes} uncommitted{" "}
            {value.changes === 1 ? "change" : "changes"}: commit or stash before
            switching.
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
