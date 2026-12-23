// A second Workstation from a folder of source, on a copy of the owner's data (scripts/preview.ts). There are at most
// two: one that agents start, without the owner's sign-ins, and one that the owner starts, with them.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { fenced } from "../fence/fence.ts";
import { alive } from "../lifecycle/swap.ts";
import { DEVELOPMENT, readJson } from "../storage/app.ts";
import { agentCopyOf } from "../storage/home.ts";
import { copyForPreview } from "../worktrees/preview-copy.ts";

const SCRIPT = fileURLToPath(
  new URL("../../../../scripts/preview.ts", import.meta.url),
);

export type Said = {
  ok?: boolean;
  running?: boolean;
  login?: string;
  error?: string;
};

export type CopyPlace = {
  /** The machine folder of the Workstation that is copied, and the owner's folder it opened. */
  home: string;
  data: string;
  /** With the owner's sign-ins: never for an agent. */
  mine: boolean;
};

const folderOf = ({ home, mine }: CopyPlace) =>
  mine ? `${home}-preview` : agentCopyOf(home, "try");

/** What runs in a copy, by the note the script keeps there. */
export function runningCopy(
  place: CopyPlace,
): { folder: string; startedAt: number } | undefined {
  const note = readJson<{ pid: number; tree: string; startedAt: string }>(
    join(folderOf(place), "core", "preview.json"),
  );
  return note !== undefined && alive(note.pid)
    ? { folder: String(note.tree), startedAt: Date.parse(note.startedAt) }
    : undefined;
}

/** Runs the script, which prints one JSON line. An agent's runs inside the fence. */
async function script(
  { home, data, mine }: CopyPlace,
  args: string[],
): Promise<Said> {
  const command = [SCRIPT, ...args, "--home", home];
  const [program, list] = mine
    ? [process.execPath, command]
    : fenced(process.execPath, [...command, "--agent"], {
        outlives: true,
        write: [folderOf({ home, data, mine })],
      });
  const { stdout } = await promisify(execFile)(program, list, {
    cwd: DEVELOPMENT,
    timeout: 20 * 60_000,
    env: { ...process.env, WORKSTATION_DATA: data },
  }).catch((error: { stdout?: string }) => {
    if (!error.stdout?.trim()) throw error;
    return { stdout: error.stdout };
  });
  return JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}") as Said;
}

export async function startCopy(
  place: CopyPlace,
  folder: string,
  /** The projects' folders, which agents in the owner's own copy may change as usual. */
  projects: readonly string[],
): Promise<void> {
  await stopCopy(place);
  // Inside the fence most of what is copied is not there, so Core copies it first.
  if (!place.mine)
    await copyForPreview({
      live: place.home,
      to: folderOf(place),
      keys: false,
      data: place.data,
    });
  const said = await script(place, [
    ...["start", "--tree", folder],
    // Their page or command told them (COPY_GETS in the protocol).
    ...(place.mine
      ? ["--agreed", ...projects.flatMap((path) => ["--folder", path])]
      : ["--copied"]),
  ]);
  if (said.ok === true) return;
  await dropCopy(place);
  throw new Error(said.error ?? "It did not start.");
}

/** A link that signs in to it once. */
export const copyLink = async (place: CopyPlace): Promise<string | undefined> =>
  (await script(place, ["status"])).login;

export async function stopCopy(place: CopyPlace): Promise<void> {
  if (existsSync(folderOf(place))) await script(place, ["stop"]);
  await dropCopy(place);
}

/** Takes away the copy of the owner's data, when a preview made it and nothing runs on it. */
export async function dropCopy(
  place: CopyPlace,
  /** Only one that did not end as it should. */
  leftOnly = false,
): Promise<void> {
  const left = existsSync(join(folderOf(place), "core", "preview.json"));
  if (runningCopy(place) === undefined && (left || !leftOnly))
    await rm(folderOf(place), { recursive: true, force: true });
}
