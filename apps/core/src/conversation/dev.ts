// Workstation's own dev worktree, as Athena works on it with admin_dev: where it stands, bringing the main branch's
// new commits in, and a preview of it (scripts/preview.ts): a second Core from the dev worktree, on its own port, with a
// copy of the owner's data home.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { devState, devWorktree, syncDev } from "./checkouts.ts";

const run = promisify(execFile);

/** The repository this Core runs from: Workstation's own. */
export const WORKSTATION_REPO = fileURLToPath(
  new URL("../../../../", import.meta.url),
);

export type DevAction = "status" | "sync" | "preview" | "stop_preview";

/** Runs scripts/preview.ts; it prints one JSON line. */
async function preview(
  args: string[],
  home: string,
): Promise<Record<string, unknown>> {
  try {
    const { stdout } = await run(
      process.execPath,
      [
        join(WORKSTATION_REPO, "scripts", "preview.ts"),
        ...args,
        "--home",
        home,
      ],
      { cwd: WORKSTATION_REPO, timeout: 20 * 60 * 1000 },
    );
    return JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}");
  } catch (error) {
    const out = (error as { stdout?: string }).stdout?.trim();
    if (out) return JSON.parse(out.split("\n").at(-1) ?? "{}");
    throw error;
  }
}

/** One admin_dev action, answered in a few lines for the agent. `home` is this Core's data home, never copied over. */
export async function devAction(
  action: DevAction,
  home: string,
): Promise<string> {
  const dev = await devWorktree(WORKSTATION_REPO);
  if (dev === undefined)
    return "Workstation's folder is not a git repository with a commit: there is no dev worktree.";
  if (action === "sync") return syncDev(dev);
  if (action === "stop_preview") {
    const result = await preview(["stop"], home);
    return result.stopped === true
      ? "Preview stopped."
      : "No preview was running.";
  }
  if (action === "preview") {
    const result = await preview(["start", "--tree", dev.path], home);
    if (result.ok !== true)
      return `The preview did not start: ${String(result.error)}`;
    return [
      `Preview running at ${String(result.url)} from ${dev.path}, on a copy of the data in ${String(result.home)}.`,
      result.login === undefined
        ? "No sign-in link: the owner can run `mise run login` against it."
        : `One-time sign-in link for the owner (5 minutes): ${String(result.login)}`,
      "Project folders are the owner's real ones: what is done in them from the preview is real. Stop it with stop_preview.",
    ].join("\n");
  }
  const state = await devState(dev);
  const running = await preview(["status"], home).catch(() => ({}));
  return [
    `Dev worktree ${dev.path} on ${dev.branch}.`,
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
