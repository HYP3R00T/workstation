// Preferences › About: which Workstation this is, and the open-source packages it is built from with their licences.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import type { AboutInfo, Licence } from "@workstation/protocol";
import { durableVersion } from "../engine/durable-info.ts";
import { fenced } from "../fence/fence.ts";
import { CODE, LIVE, versionIn } from "../storage/live.ts";

function run(
  program: string,
  args: readonly string[],
  timeout: number,
  maxBuffer = 1024 * 1024,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      ...fenced(program, args),
      { cwd: CODE, timeout, encoding: "utf8", maxBuffer, windowsHide: true },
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
  const [commit, branch] =
    LIVE === undefined
      ? await Promise.all([
          run("git", ["rev-parse", "--short", "HEAD"], 3000),
          run("git", ["rev-parse", "--abbrev-ref", "HEAD"], 3000),
        ])
      : [versionIn(CODE)?.commit.slice(0, 7)];
  return {
    version: version(),
    ...(commit === undefined ? {} : { commit }),
    ...(branch === undefined || branch === "HEAD" ? {} : { branch }),
    ...(LIVE === undefined ? {} : { live: LIVE.root }),
    node: process.versions.node,
    pi: durableVersion,
  };
}

let licences: Promise<Licence[]> | undefined;

/** Every package installed for production, with its licence, from pnpm; read once. */
export function listLicences(): Promise<Licence[]> {
  licences ??= (async () => {
    const out = await run(
      LIVE?.pnpm ?? "pnpm",
      [
        ...(LIVE === undefined ? [] : [`--config.store-dir=${LIVE.store}`]),
        "-r",
        "licenses",
        "list",
        "--prod",
        "--json",
      ],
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
