// Moving the installed app to a release: its package is fetched, checked and tried, and then it goes as with any other
// version (update.ts), with a backup and a way back. Nothing is built here.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { needSystemProgram } from "../fence/system-programs.ts";
import {
  type AppAbout,
  appAt,
  PACKAGE_FORMAT,
  packageIn,
  readJson,
  versionAt,
} from "../storage/app.ts";
import type { Home } from "../storage/home.ts";
import { fetchFile, type Report } from "./fetch-file.ts";
import { channelOf, listReleases, noNewer, offered } from "./releases.ts";
import type { Outcome } from "./swap.ts";
import { installPackage, update } from "./update.ts";

/** Moves the app to a published version. */
export async function updateToRelease(
  home: Home,
  version: string,
  report: Report = () => {},
): Promise<Outcome> {
  const release = (await listReleases("beta")).find(
    (one) => one.version === version,
  );
  if (release === undefined)
    return {
      ...{ ok: false, step: "fetch" },
      detail: `There is no release ${version} for this computer.`,
    };
  const work = join(appAt(home.app).root, "download");
  rmSync(work, { recursive: true, force: true });
  const fresh = join(work, "new");
  mkdirSync(fresh, { recursive: true, mode: 0o700 });
  try {
    report("download");
    const file = await fetchFile(release.file, join(work, "file"), report);
    report("unpack");
    execFileSync(needSystemProgram("tar"), [
      ...["-xzf", file, "-C", fresh, "--strip-components=1"],
      ...["--no-same-owner", "--no-same-permissions"],
    ]);
    const made = packageIn(fresh);
    if (made?.version !== version || made.release !== true)
      throw new Error(`The file is not Workstation ${version}.`);
    if (made.format !== PACKAGE_FORMAT)
      throw new Error(
        `${version} is packed in a way this version does not know. Install it anew.`,
      );
    return await installPackage(home, fresh, report);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Moves the app to the newest release the owner's setting offers. While there is none, an app that was built here goes on
 * with the newest finished work of its source.
 */
export async function updateNewest(
  home: Home,
  report: Report = () => {},
): Promise<Outcome> {
  const app = appAt(home.app);
  const now = versionAt(app, "current");
  if (now === undefined) return update(home, undefined, undefined, report);
  const offer = await offered(channelOf(home), now);
  if (offer === undefined)
    return readJson<AppAbout>(app.about) === undefined
      ? { ok: true, step: "start", detail: "There is no release yet." }
      : update(home, undefined, undefined, report);
  return offer.newer
    ? updateToRelease(home, offer.release.version, report)
    : { ok: true, step: "start", detail: noNewer(offer, now) };
}
