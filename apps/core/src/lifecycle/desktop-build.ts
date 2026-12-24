// The desktop app of the version that is installed, built from the same commit until there are releases to get it from.
// Core comes first and never waits for it: what goes wrong here is said, and Core is as new as it is.
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type AppAbout,
  appAt,
  packageIn,
  readJson,
  versionAt,
} from "../storage/app.ts";
import { downloadOf } from "../storage/download.ts";
import { type Home, writePrivateFile } from "../storage/home.ts";
import { inBuild, layOut } from "./build.ts";
import {
  installedDesktop,
  matchDesktop,
  type Report,
  runningDesktop,
} from "./desktop.ts";
import { tail } from "./swap.ts";

/** About what Electron's file is, which a build downloads once for each version of it. */
export const ELECTRON_MB = 120;

/** Whether the desktop app has to be built here: the version that runs names none, and came from source. */
export function mustBuildDesktop(home: Home): boolean {
  const app = appAt(home.app);
  const now = versionAt(app, "current");
  return (
    now !== undefined &&
    now.desktop === undefined &&
    readJson<AppAbout>(app.about) !== undefined
  );
}

/** Builds the desktop app of the version that runs, and has that version name it. */
export async function buildDesktop(home: Home, report: Report): Promise<void> {
  const app = appAt(home.app);
  const now = versionAt(app, "current");
  if (now === undefined) throw new Error("Workstation is not installed.");
  report("packages");
  try {
    const source = layOut(app, now.commit);
    const script = "apps/desktop/scripts/pack.ts";
    if (!existsSync(join(source, script)))
      throw new Error("This version has no desktop app.");
    report("pack");
    const { version } =
      readJson<{ version: string }>(
        join(source, "apps/desktop/node_modules/electron/package.json"),
      ) ?? {};
    // One folder for each version of Electron, so that an old one goes when a new one came.
    const kept = join(app.store, "electron");
    const made = join(app.build, "desktop");
    inBuild(
      app,
      [process.execPath, script, "--to", made],
      [app.build, app.store],
      {
        cwd: source,
        env: { electron_config_cache: join(kept, version ?? "any") },
      },
    );
    const name = readdirSync(made).find((one) => one.endsWith(".tar.gz"));
    if (name === undefined) throw new Error("No file was made.");
    const file = join(now.folder, "desktop.tar.gz");
    const desktop = downloadOf(join(made, name), pathToFileURL(file).href);
    renameSync(join(made, name), file);
    await writePrivateFile(
      join(now.folder, "package.json"),
      `${JSON.stringify({ ...packageIn(now.folder), desktop }, null, 2)}\n`,
    );
    for (const old of existsSync(kept) ? readdirSync(kept) : [])
      if (old !== version) rmSync(join(kept, old), { recursive: true });
  } finally {
    rmSync(app.build, { recursive: true, force: true });
  }
}

/** Brings the desktop app, if one is installed, to the version that runs. Says what the owner should know. */
export async function bringDesktop(
  home: Home,
  report: Report,
): Promise<string | undefined> {
  const before = installedDesktop(home)?.version;
  if (before === undefined) return undefined;
  try {
    if (mustBuildDesktop(home)) await buildDesktop(home, report);
  } catch (error) {
    return `The desktop app stays at ${before}: ${tail(error)}`;
  }
  const problem = await matchDesktop(home, report);
  if (problem !== undefined || installedDesktop(home)?.version === before)
    return problem;
  return runningDesktop(home) === undefined
    ? "The desktop app is new too."
    : "The desktop app is new too, once you open it again.";
}
