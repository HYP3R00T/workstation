// The installed app: where the owner's Core runs from, apart from where Workstation is developed. It holds finished
// versions, each a whole package (install/pack/pack.ts), and what builds new ones from the source. Agents can read it and
// change none of it, nor the command (base/storage/home.ts).
//
//   ~/.local/bin/workstation        the command
//   ~/.workstation/app/versions     a folder for each: a release's by its version, one built here by its commit
//   ~/.workstation/app/current      a link to the version that runs
//   ~/.workstation/app/previous     and to the one from before
//   ~/.workstation/app/desktop      the desktop app, if it is installed: versions and `current` in the same way
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of the code that is running: a package, or the source. */
export const CODE = fileURLToPath(new URL("../../../../../", import.meta.url));

export type App = {
  root: string;
  versions: string;
  current: string;
  previous: string;
  /** Where new versions come from. */
  about: string;
  /** What building needs: pnpm and its packages, the commits fetched, and a folder for the build itself. */
  pnpm: string;
  store: string;
  repository: string;
  build: string;
  desktop: Versions;
};

/** A folder of versions, and the one that is used. */
export type Versions = { root: string; versions: string; current: string };

export type AppAbout = {
  /** The folder Workstation is developed in, and the branch whose newest commit is the newest version. */
  source: string;
  branch: string;
};

/** Raised when what is in a package moves, so that an installer knows what it has. */
export const PACKAGE_FORMAT = 1;

/** A package's `package.json`. */
export type Package = {
  name: "workstation";
  version: string;
  type: "module";
  private: true;
  format: number;
  platform: string;
  arch: string;
  node: string;
  commit: string;
  subject: string;
  builtAt: string;
  /** What it and the interfaces that talk with it go by (packages/protocol). */
  protocol: number;
  /** It was published with this version (docs/designs/releases.md). One that was built here has only its commit. */
  release?: boolean;
  /** The desktop app of the same version, once there is one. */
  desktop?: Download;
};

/** Where a file comes from: `https:`, or `file:` when it was built here. */
export type Download = {
  version: string;
  protocol: number;
  url: string;
  sha256: string;
};

/** The desktop app's `part.json`. */
export type Part = {
  name: "desktop";
  version: string;
  protocol: number;
  platform: string;
  arch: string;
  /** What starts it, from its folder. */
  program: string;
  /** Its picture among the computer's applications, from its folder. */
  icon?: string;
};

export const appAt = (root: string): App => {
  const kit = join(root, "from-source");
  return {
    root,
    versions: join(root, "versions"),
    current: join(root, "current"),
    previous: join(root, "previous"),
    about: join(root, "app.json"),
    pnpm: join(kit, "pnpm", "pnpm"),
    store: join(kit, "store"),
    repository: join(kit, "repository.git"),
    build: join(kit, "build"),
    desktop: {
      root: join(root, "desktop"),
      versions: join(root, "desktop", "versions"),
      current: join(root, "desktop", "current"),
    },
  };
};

export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/** The package in a folder, once it is whole. The source has no `format`. */
export function packageIn(folder: string): Package | undefined {
  const about = readJson<Package>(join(folder, "package.json"));
  return about?.format === undefined ? undefined : about;
}

/** The version a link of the app leads to. */
export function versionAt(app: App, link: "current" | "previous") {
  try {
    const folder = join(app.versions, basename(readlinkSync(app[link])));
    const about = packageIn(folder);
    return about && { folder, ...about };
  } catch {
    return undefined;
  }
}

/** The folder of the version made from a commit, by the commit alone: a release's folder has another name. */
export function versionOf(app: App, commit: string): string | undefined {
  try {
    return readdirSync(app.versions)
      .map((name) => join(app.versions, name))
      .find((folder) => packageIn(folder)?.commit === commit);
  } catch {
    return undefined;
  }
}

/** What a version is called to the owner. */
export const nameOf = ({
  version,
  commit,
  release,
}: Pick<Package, "version" | "commit" | "release">): string =>
  release ? version : commit.slice(0, 7);

/** The app that the code in `code` is a version of, or undefined for source or a package elsewhere. */
export function appOf(code: string): App | undefined {
  const versions = dirname(resolve(code));
  const app = appAt(dirname(versions));
  return basename(versions) === "versions" && packageIn(code) !== undefined
    ? app
    : undefined;
}

/** The app that is running, if one is. */
export const APP = appOf(CODE);

/** Where Workstation is developed: what the app is built from, or the folder of code that is running. */
export const DEVELOPMENT =
  (APP && readJson<AppAbout>(APP.about)?.source) ?? CODE;
