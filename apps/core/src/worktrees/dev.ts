// Workstation's own dev worktree, as Athena works on it with admin_dev: where it stands, bringing the main branch's
// new commits in, and a preview (scripts/preview.ts): a second Core, on its own port, with a copy of the owner's data
// home, from the dev worktree or, without one, from the main checkout. And merging it back with admin_merge
// (scripts/merge-dev.ts), now or at a set time. Nothing here makes a dev worktree: only a project with Dev worktree on
// does, for its workers. Without one, development happens on the main checkout's branch.
import { execFile, spawn } from "node:child_process";
import { openSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { fenced } from "../fence/fence.ts";
import { needSystemProgram, systemProgram } from "../fence/system-programs.ts";
import {
  DEV_BRANCH,
  devState,
  existingDevWorktree,
  git,
  mainTree,
  syncDev,
} from "./checkouts.ts";
import { copyForPreview } from "./preview-copy.ts";

const run = promisify(execFile);
const system = async (program: string, args: string[]) =>
  run(needSystemProgram(program), args);

/** The repository this Core runs from: Workstation's own. */
export const WORKSTATION_REPO = fileURLToPath(
  new URL("../../../../", import.meta.url),
);

type DevAction = "status" | "sync" | "preview" | "stop_preview";

/** Runs scripts/preview.ts, which prints one JSON line. Agents can change it, so it runs inside the fence. */
async function preview(
  args: string[],
  home: string,
  data?: string,
): Promise<Record<string, unknown>> {
  try {
    const { stdout } = await run(
      ...fenced(
        process.execPath,
        [
          join(WORKSTATION_REPO, "scripts", "preview.ts"),
          ...args,
          "--home",
          home,
          "--agent",
        ],
        { outlives: true },
      ),
      {
        cwd: WORKSTATION_REPO,
        timeout: 20 * 60 * 1000,
        ...(data === undefined
          ? {}
          : { env: { ...process.env, WORKSTATION_DATA: data } }),
      },
    );
    return JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}");
  } catch (error) {
    const out = (error as { stdout?: string }).stdout?.trim();
    if (out) return JSON.parse(out.split("\n").at(-1) ?? "{}");
    throw error;
  }
}

/** One admin_dev action. `home` is the machine folder; `data` is the owner folder the running Core actually opened. */
export async function devAction(
  action: DevAction,
  home: string,
  data?: string,
): Promise<string> {
  const dev = await existingDevWorktree(WORKSTATION_REPO);
  const none = `No dev worktree: development happens in ${WORKSTATION_REPO}${(await mainTree(WORKSTATION_REPO)) === undefined ? "" : `, on its checked-out branch`}.`;
  if (action === "sync") return dev === undefined ? none : syncDev(dev);
  if (action === "stop_preview") {
    const result = await preview(["stop"], home);
    return result.stopped === true
      ? "Preview stopped."
      : "No preview was running.";
  }
  const tree = dev?.path ?? WORKSTATION_REPO;
  if (action === "preview") {
    // Inside the fence most of what is copied is not there, so Core copies it first.
    await preview(["stop"], home);
    await copyForPreview({ live: home, to: `${home}-try`, keys: false, data });
    const result = await preview(
      ["start", "--copied", "--tree", tree],
      home,
      data,
    );
    if (result.ok !== true)
      return `The preview did not start: ${String(result.error)}`;
    return [
      `Preview running at ${String(result.url)} from ${tree}, on a copy of the data in ${String(result.home)}, without the owner's sign-ins and secrets: its agents answer from the built-in model. To try it with those, the owner runs \`node scripts/preview.ts start\`.`,
      result.login === undefined
        ? "No sign-in link: the owner can run `mise run login` against it."
        : `One-time sign-in link for the owner (5 minutes): ${String(result.login)}`,
      "Project folders are the owner's real ones: what is done in them from the preview is real. Stop it with stop_preview.",
    ].join("\n");
  }
  const state = dev === undefined ? undefined : await devState(dev);
  const running = await preview(["status"], home).catch(() => ({}));
  return [
    dev === undefined ? none : `Dev worktree ${dev.path} on ${dev.branch}.`,
    state === undefined
      ? ""
      : `${state.ahead} commit${state.ahead === 1 ? "" : "s"} ahead of ${state.main}, ${state.behind} behind, ${state.uncommitted} uncommitted change${state.uncommitted === 1 ? "" : "s"}.`,
    (running as { running?: boolean }).running === true
      ? `Preview running at ${String((running as { url?: string }).url)}.`
      : "No preview running.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Whether there is a dev branch to merge. */
async function hasDevBranch(repo: string): Promise<boolean> {
  return git(repo, [
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${DEV_BRANCH}`,
  ]).then(
    () => true,
    () => false,
  );
}

const MERGE_UNIT = "workstation-merge";

/** The merge script's command line, for this Core's home and a ledger row. */
function mergeCommand(home: string, work: string | undefined): string[] {
  return [
    process.execPath,
    join(WORKSTATION_REPO, "scripts", "merge-dev.ts"),
    "--home",
    home,
    ...(work === undefined ? [] : ["--work", work]),
  ];
}

/** Starts the merge script now, apart from Core: it outlives the restart it causes. Its output goes to the logs. */
async function mergeNow(
  home: string,
  work: string | undefined,
): Promise<string> {
  const logs = join(home, "logs");
  await mkdir(logs, { recursive: true });
  const log = openSync(join(logs, "merge.log"), "a", 0o600);
  const [command, ...args] = mergeCommand(home, work);
  spawn(command ?? process.execPath, args, {
    cwd: WORKSTATION_REPO,
    detached: true,
    stdio: ["ignore", log, log],
  }).unref();
  return `The merge started. It merges in a temporary worktree, runs the checks (several minutes), fast-forwards only if they pass, then restarts Core, which finishes running turns first: this turn may be cut off and continue after. The outcome goes to the work ledger and ${join(home, "core", "merges.jsonl")}.`;
}

/**
 * Schedules the merge with a systemd user timer (`at` where systemd is missing), so it runs whether or not Core is up.
 * `at` is a local time, `YYYY-MM-DD HH:MM`.
 */
async function scheduleMerge(
  home: string,
  at: string,
  work: string | undefined,
): Promise<string> {
  const when = at.trim();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(when))
    throw new Error("Give the time as YYYY-MM-DD HH:MM, local time.");
  if (new Date(when.replace(" ", "T")).getTime() <= Date.now())
    throw new Error(`${when} has passed.`);
  const unit = `${MERGE_UNIT}-${when.replace(/\D/g, "")}`;
  const command = mergeCommand(home, work);
  try {
    await system("systemd-run", [
      "--user",
      `--unit=${unit}`,
      `--on-calendar=${when}`,
      "--timer-property=AccuracySec=1s",
      "--collect",
      `--working-directory=${WORKSTATION_REPO}`,
      `--setenv=PATH=${process.env.PATH ?? ""}`,
      "--",
      ...command,
    ]);
    return `Merge scheduled for ${when} (systemd timer ${unit}.timer). Cancel it with action cancel.`;
  } catch (error) {
    if ((error as { code?: string }).code !== "ENOENT") throw error;
  }
  const stamp = when.replace(/\D/g, "");
  const line = `cd ${quote(WORKSTATION_REPO)} && ${command.map(quote).join(" ")} >> ${quote(join(home, "logs", "merge.log"))} 2>&1\n`;
  await new Promise<void>((done, fail) => {
    const child = spawn(systemProgram("at") ?? "/usr/bin/at", ["-t", stamp], {
      stdio: ["pipe", "ignore", "pipe"],
    });
    child.on("error", () =>
      fail(new Error("Neither systemd-run nor at is here to schedule with.")),
    );
    child.on("exit", (code) =>
      code === 0 ? done() : fail(new Error(`at exited with ${code}.`)),
    );
    child.stdin.end(line);
  });
  return `Merge scheduled for ${when} with at (list with atq, cancel with atrm).`;
}

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

/** The scheduled merges, and the last few outcomes. */
export async function mergeList(home: string): Promise<string> {
  const timers = await system("systemctl", [
    "--user",
    "list-timers",
    `${MERGE_UNIT}-*`,
    "--all",
    "--no-legend",
  ]).then(
    ({ stdout }) => stdout.trim(),
    () => "",
  );
  const past = await readFile(join(home, "core", "merges.jsonl"), "utf8").then(
    (text) =>
      text
        .split("\n")
        .flatMap((line) => {
          try {
            const item = JSON.parse(line) as Record<string, unknown>;
            if (
              typeof item.endedAt !== "string" ||
              typeof item.ok !== "boolean" ||
              typeof item.step !== "string" ||
              typeof item.detail !== "string"
            )
              return [];
            return [
              `- ${item.endedAt} ${item.ok ? "ok" : `failed at ${item.step}`}: ${item.detail.replace(/\s+/g, " ").slice(0, 240)}`,
            ];
          } catch {
            return [];
          }
        })
        .slice(-5),
    () => [],
  );
  return [
    timers === "" ? "No merge scheduled." : `Scheduled:\n${timers}`,
    past.length === 0 ? "No merges yet." : `Last merges:\n${past.join("\n")}`,
  ].join("\n");
}

/** Cancels a scheduled merge by its timer's name. */
async function cancelMerge(unit: string): Promise<string> {
  const name = unit.replace(/\.(timer|service)$/, "");
  if (!name.startsWith(`${MERGE_UNIT}-`))
    throw new Error(`Name a merge timer (${MERGE_UNIT}-…), from action list.`);
  await system("systemctl", ["--user", "stop", `${name}.timer`]);
  return `Cancelled ${name}.`;
}

type MergeRequest = {
  action: "now" | "schedule" | "list" | "cancel";
  at?: string | undefined;
  unit?: string | undefined;
  work?: string | undefined;
};

/** One admin_merge action. */
export async function mergeAction(
  request: MergeRequest,
  home: string,
): Promise<string> {
  if (
    (request.action === "now" || request.action === "schedule") &&
    !(await hasDevBranch(WORKSTATION_REPO))
  )
    return `There is no ${DEV_BRANCH} branch to merge: development happens directly in ${WORKSTATION_REPO}.`;
  if (request.action === "now") return mergeNow(home, request.work);
  if (request.action === "schedule")
    return scheduleMerge(home, request.at ?? "", request.work);
  if (request.action === "cancel") return cancelMerge(request.unit ?? "");
  return mergeList(home);
}
