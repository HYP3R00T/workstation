// The live copy: the folder the owner's Core runs from, apart from where Workstation is developed. It holds finished
// versions, each a commit with its packages and the built web app, and all that starts them: Node, pnpm, the packages
// downloaded for them, and a copy of the repository. Agents can read it and change none of it (storage/home.ts).
//
//   ~/.workstation-live/workstation     what the owner runs: start, stop, update, login
//   ~/.workstation-live/current         a link to the version that runs
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of the code that is running. */
export const CODE = fileURLToPath(new URL("../../../../", import.meta.url));

export type Live = {
  root: string;
  /** What the owner runs. */
  launcher: string;
  node: string;
  pnpm: string;
  /** Where it takes versions from, and which ran before. */
  about: string;
  repository: string;
  versions: string;
  current: string;
  /** pnpm's packages, and the home folder, temporary folder and trial of a build. */
  store: string;
  build: string;
};

export type LiveAbout = {
  /** The development folder, and the branch whose newest commit is the newest version. */
  source: string;
  branch: string;
  /** The commit that ran before this one. */
  previous?: string;
};

export type Version = { commit: string; subject: string; builtAt: string };

export const liveAt = (root: string): Live => ({
  root,
  launcher: join(root, "workstation"),
  node: join(root, "node", "bin", "node"),
  pnpm: join(root, "pnpm", "pnpm"),
  about: join(root, "live.json"),
  repository: join(root, "repository.git"),
  versions: join(root, "versions"),
  current: join(root, "current"),
  store: join(root, "store"),
  build: join(root, "build"),
});

export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/** The version in a folder, once it is built. */
export const versionIn = (folder: string): Version | undefined =>
  readJson<Version>(join(folder, "version.json"));

/** The live copy that the code in `code` belongs to, or undefined for a folder of code. */
export function liveOf(code: string): Live | undefined {
  const versions = dirname(resolve(code));
  const live = liveAt(dirname(versions));
  return basename(versions) === "versions" && existsSync(live.about)
    ? live
    : undefined;
}

/** The live copy that is running, if one is. */
export const LIVE = liveOf(CODE);

/** Where Workstation is developed: the live copy's source, or the folder of code that is running. */
export const DEVELOPMENT =
  (LIVE && readJson<LiveAbout>(LIVE.about)?.source) ?? CODE;
