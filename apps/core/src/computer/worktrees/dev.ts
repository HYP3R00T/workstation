// Workstation's own development, as Athena works on it with admin_dev: where it stands, bringing the main branch's new
// commits into a dev worktree, and merging dev into the main
// branch with it too (cli/merge-dev.ts), now or at a set time. Nothing here makes a dev worktree: only a
// project with Dev worktree on does, for its workers. The scripts are those of the installed app, never of the
// development folder.

import { execFile, spawn } from "node:child_process";
import { openSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { quote } from "../../base/shared/shell.ts";
import {
  needSystemProgram,
  systemProgram,
} from "../../base/shared/system-programs.ts";
import { APP, CODE, DEVELOPMENT, packageIn } from "../../base/storage/app.ts";
import {
  DEV_BRANCH,
  devState,
  existingDevWorktree,
  git,
  mainTree,
  syncDev,
} from "./checkouts.ts";

const run = promisify(execFile);
const system = async (program: string, args: string[]) =>
  run(needSystemProgram(program), args);

const commits = (count: string) =>
  `${count} ${count === "1" ? "commit" : "commits"}`;

/** Where a development folder without a dev worktree stands, against the main branch and the version that runs. */
export async function folderState(
  folder: string,
  runs = packageIn(CODE)?.commit,
): Promise<string> {
  const said = `No dev worktree: development happens in ${folder}`;
  if ((await mainTree(folder)) === undefined) return `${said}.`;
  const branch = await git(folder, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const missing = (from: string) =>
    git(folder, ["rev-list", "--count", `${from}..HEAD`]).catch(
      () => undefined,
    );
  const unmerged = branch === "main" ? undefined : await missing("main");
  const notRun = runs === undefined ? undefined : await missing(runs);
  const changed = await git(folder, ["status", "--porcelain"]);
  const files = changed === "" ? 0 : changed.split("\n").length;
  return [
    `${said}, on the branch ${branch}, at ${await git(folder, ["log", "-1", "--format=%h %s"])}.`,
    ...(unmerged === undefined ? [] : [`${commits(unmerged)} not in main.`]),
    ...(notRun === undefined
      ? []
      : [`${commits(notRun)} not in what the owner runs.`]),
    `${files} uncommitted ${files === 1 ? "file" : "files"}, which may be somebody else's work.`,
  ].join(" ");
}

/** The checkout Workstation's development happens in. */
export const devFolder = async (): Promise<string> =>
  (await existingDevWorktree(DEVELOPMENT))?.path ?? DEVELOPMENT;

/** Where Workstation's development stands, or the main branch's new commits brought into its dev worktree. */
export async function devAction(action: "status" | "sync"): Promise<string> {
  const dev = await existingDevWorktree(DEVELOPMENT);
  if (dev === undefined) return folderState(DEVELOPMENT);
  if (action === "sync") return syncDev(dev);
  const state = await devState(dev);
  if (state === undefined) return `Dev worktree ${dev.path} on ${dev.branch}.`;
  return [
    `Dev worktree ${dev.path} on ${dev.branch}.`,
    `${state.ahead} commit${state.ahead === 1 ? "" : "s"} ahead of ${state.main}, ${state.behind} behind, ${state.uncommitted} uncommitted change${state.uncommitted === 1 ? "" : "s"}.`,
  ].join("\n");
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

const MERGE = fileURLToPath(new URL("../../cli/merge-dev.ts", import.meta.url));
const MERGE_UNIT = "workstation-merge";

/** The merge script's command line, for this Core's home and a ledger row. */
function mergeCommand(
  home: string,
  work: string | undefined,
  update?: string | undefined,
  release?: string | undefined,
): string[] {
  return [
    process.execPath,
    // Through the link, so that a merge set for later finds the version that runs then.
    APP === undefined ? MERGE : join(APP.current, relative(CODE, MERGE)),
    ...["--home", home, "--repo", DEVELOPMENT],
    ...(work === undefined ? [] : ["--work", work]),
    ...(update === undefined ? [] : ["--commit", update, "--update"]),
    ...(release === undefined ? [] : ["--commit", release, "--stable"]),
  ];
}

/** Starts the merge script now, apart from Core: it outlives a restart. Its output goes to the logs. */
async function mergeNow(
  home: string,
  work: string | undefined,
  update: string | undefined,
  release: string | undefined,
): Promise<string> {
  const logs = join(home, "logs");
  await mkdir(logs, { recursive: true });
  const log = openSync(join(logs, "merge.log"), "a", 0o600);
  const [command, ...args] = mergeCommand(home, work, update, release);
  spawn(command ?? process.execPath, args, {
    cwd: DEVELOPMENT,
    detached: true,
    stdio: ["ignore", log, log],
  }).unref();
  return `The merge started. It merges in a temporary worktree, runs the checks (several minutes) and changes the main branch only if they pass. ${update === undefined ? "Nothing restarts." : "Then the update to it is built and tried, and Workstation restarts."} End your turn now, and do not wait or look for it: Core starts a turn for you here when it has ended, and says how it went.`;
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
      `--working-directory=${DEVELOPMENT}`,
      `--setenv=PATH=${process.env.PATH ?? ""}`,
      "--",
      ...command,
    ]);
    return `Merge scheduled for ${when} (systemd timer ${unit}.timer). Cancel it with action cancel.`;
  } catch (error) {
    if ((error as { code?: string }).code !== "ENOENT") throw error;
  }
  const stamp = when.replace(/\D/g, "");
  const line = `cd ${quote(DEVELOPMENT)} && ${command.map(quote).join(" ")} >> ${quote(join(home, "logs", "merge.log"))} 2>&1\n`;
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
  update?: string | undefined;
  release?: string | undefined;
};

/** One merge action of admin_dev. */
export async function mergeAction(
  request: MergeRequest,
  home: string,
): Promise<string> {
  if (request.action === "now" || request.action === "schedule") {
    // The script works outside the fence, so it must be one no agent can change.
    if (APP === undefined)
      return "Merging works only from the installed app, and this Workstation runs from a folder of code.";
    if (!(await hasDevBranch(DEVELOPMENT)))
      return `There is no ${DEV_BRANCH} branch to merge: development happens directly in ${DEVELOPMENT}.`;
  }
  if (request.action === "now")
    return mergeNow(home, request.work, request.update, request.release);
  if (request.action === "schedule")
    return scheduleMerge(home, request.at ?? "", request.work);
  if (request.action === "cancel") return cancelMerge(request.unit ?? "");
  return mergeList(home);
}
