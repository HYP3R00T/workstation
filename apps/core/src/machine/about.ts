// Preferences › About: which Workstation this is (its version and the commit of its checkout), whether the checkout's
// branch has newer commits on its remote, and the open-source packages it is built from with their licences. Nothing
// here changes the checkout: updating stays `git pull`, done by the owner.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AboutInfo, Licence, UpdateCheck } from "@workstation/protocol";
import { durableVersion } from "../engine/durable-info.ts";

/** The repository's root folder: Core runs from its checkout. */
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function run(
  program: string,
  args: readonly string[],
  timeout: number,
  maxBuffer = 1024 * 1024,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      program,
      args,
      { cwd: ROOT, timeout, encoding: "utf8", maxBuffer, windowsHide: true },
      (error, stdout) => resolve(error === null ? stdout.trim() : undefined),
    );
  });
}

function version(): string {
  try {
    const json = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { version?: string };
    return json.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export async function aboutInfo(): Promise<AboutInfo> {
  const [commit, branch] = await Promise.all([
    run("git", ["rev-parse", "--short", "HEAD"], 3000),
    run("git", ["rev-parse", "--abbrev-ref", "HEAD"], 3000),
  ]);
  return {
    version: version(),
    ...(commit === undefined ? {} : { commit }),
    ...(branch === undefined || branch === "HEAD" ? {} : { branch }),
    node: process.versions.node,
    pi: durableVersion,
  };
}

/**
 * Compares the checkout's commit with its branch's upstream on the remote, asking the remote with `git ls-remote`: no
 * fetch, so nothing in the checkout changes.
 */
export async function checkForUpdates(): Promise<UpdateCheck> {
  const at = Date.now();
  const upstream = await run(
    "git",
    ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    3000,
  );
  if (upstream === undefined)
    return {
      at,
      status: "unknown",
      message: "This branch follows no remote branch.",
    };
  const slash = upstream.indexOf("/");
  const remote = upstream.slice(0, slash);
  const branch = upstream.slice(slash + 1);
  const [local, listed] = await Promise.all([
    run("git", ["rev-parse", "HEAD"], 3000),
    run("git", ["ls-remote", remote, `refs/heads/${branch}`], 15_000),
  ]);
  const latest = listed?.split(/\s+/)[0];
  if (local === undefined || latest === undefined || latest === "")
    return { at, status: "unknown", message: `Could not reach ${remote}.` };
  if (latest === local) return { at, status: "current", upstream };
  // A remote commit this checkout already has is behind it, not ahead: nothing to pull.
  const known = await run(
    "git",
    ["merge-base", "--is-ancestor", latest, "HEAD"],
    3000,
  );
  if (known !== undefined) return { at, status: "current", upstream };
  return { at, status: "behind", upstream, latest: latest.slice(0, 7) };
}

let licences: Promise<Licence[]> | undefined;

/** Every package installed for production, with its licence, from pnpm; read once. */
export function listLicences(): Promise<Licence[]> {
  licences ??= (async () => {
    const out = await run(
      "pnpm",
      ["-r", "licenses", "list", "--prod", "--json"],
      60_000,
      64 * 1024 * 1024,
    );
    if (out === undefined) {
      licences = undefined;
      return [];
    }
    const parsed = JSON.parse(out) as Record<
      string,
      {
        name: string;
        versions: string[];
        license?: string;
        author?: string;
        homepage?: string;
      }[]
    >;
    const list: Licence[] = [];
    for (const [licence, packages] of Object.entries(parsed))
      for (const item of packages)
        if (!item.name.startsWith("@workstation/"))
          list.push({
            name: item.name,
            versions: item.versions,
            licence: item.license ?? licence,
            ...(item.author === undefined ? {} : { author: item.author }),
            ...(item.homepage === undefined ? {} : { homepage: item.homepage }),
          });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  })();
  return licences;
}
