// The releases of Workstation, as GitHub publishes them (.github/workflows/release.yml), and which of them the app that
// is installed can move to. The owner's setting says which ones they are offered: the stable ones, or the dev versions too. Moving
// is release-update.ts. See docs/develop/releases.md.
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  type SettingKey,
  settingDefinition,
  validSettingValue,
} from "@workstation/protocol/settings";
import { compareVersions, readVersion } from "../../base/shared/version.ts";
import {
  type AppAbout,
  appAt,
  type Package,
  readJson,
} from "../../base/storage/app.ts";
import { type Home, writePrivateFile } from "../../base/storage/home.ts";
import { asObject, readOrStop } from "../../base/storage/json-file.ts";
import { tellChannel } from "./client.ts";
import { runningCore } from "./swap.ts";

export const REPOSITORY = "HYP3R00T/workstation";
/** Tests and rehearsals read a list of their own. */
const listAddress = (): string =>
  process.env.WORKSTATION_RELEASES ??
  `https://api.github.com/repos/${REPOSITORY}/releases?per_page=100`;
const PATIENCE_MS = 20_000;

/** The stable versions alone, or also the dev version that every merge makes. */
export type Channel = "stable" | "dev";

type File = { url: string; sha256: string };

export type Release = {
  version: string;
  dev: boolean;
  /** What changed, in Markdown. Others may have written it: it is shown, never followed. */
  notes: string;
  /** Its page. */
  url: string;
  at: string;
  /** The package for this computer, and what the release says of itself (`release.json`). */
  file: File;
  about: File;
};

export type Offer = {
  /** The newest of the channel. */
  release: Release;
  /** Whether it is newer than what runs. */
  newer: boolean;
  /** What it brings, with the notes of the dev versions between. */
  notes: string;
};

export const CHANNEL: SettingKey = "updates.channel";

/** A setting of this computer as the owner left it, read from its file: the command asks too, without Core. */
export function localSetting(home: Home, key: SettingKey): unknown {
  const setting = settingDefinition(key);
  const kept = readJson<{ values?: Record<string, unknown> }>(
    home.localPreferences,
  )?.values?.[key];
  return setting !== undefined && validSettingValue(setting, kept)
    ? kept
    : undefined;
}

/**
 * Which versions the owner wants. An app that was installed from
 * its source has what no stable version has yet, so until the owner chooses it gets the dev versions.
 */
export function channelOf(home: Home): Channel {
  const kept = localSetting(home, CHANNEL);
  if (kept !== undefined) return kept as Channel;
  return readJson<AppAbout>(appAt(home.app).about) === undefined
    ? "stable"
    : "dev";
}

/**
 * Changes that, from a terminal: only who may write the file does. A running Core reads it again, as it does with the
 * switch of the page; a program that signs in may change no setting (http/owner-only.ts).
 */
export async function keepChannel(home: Home, to: Channel): Promise<void> {
  const file = home.localPreferences;
  const kept =
    readOrStop(file, asObject<{ values: Record<string, unknown> }>) ?? {};
  mkdirSync(home.core, { recursive: true, mode: 0o700 });
  await writePrivateFile(
    file,
    `${JSON.stringify({ ...kept, values: { ...kept.values, [CHANNEL]: to } }, null, 2)}\n`,
  );
  if (runningCore(home) !== undefined) await tellChannel(home);
}

async function read(url: string): Promise<unknown> {
  if (url.startsWith("file:"))
    return JSON.parse(await readFile(fileURLToPath(url), "utf8"));
  let answer: Response;
  try {
    answer = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "workstation" },
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
  } catch {
    throw new Error("GitHub could not be reached.");
  }
  if (!answer.ok)
    throw new Error(`GitHub did not list the releases (${answer.status}).`);
  return answer.json();
}

/** As GitHub's API gives a release; only what is read here. */
type Listed = {
  tag_name?: string;
  draft?: boolean;
  body?: string | null;
  html_url?: string;
  published_at?: string | null;
  assets?: {
    name?: string;
    digest?: string | null;
    browser_download_url?: string;
  }[];
};

/** A release that this computer can run; any other is left out. */
function releaseOf(listed: Listed): Release | undefined {
  const text = listed.tag_name?.replace(/^v/, "") ?? "";
  const version = readVersion(text);
  if (version === undefined || listed.draft === true) return undefined;
  const file = (name: string): File | undefined => {
    const asset = listed.assets?.find((one) => one.name === name);
    const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? "")?.[1];
    const url = asset?.browser_download_url;
    return sha256 === undefined || url === undefined
      ? undefined
      : { url, sha256 };
  };
  const { platform, arch } = process;
  const made = file(`workstation-${text}-${platform}-${arch}.tar.gz`);
  const about = file("release.json");
  if (made === undefined || about === undefined) return undefined;
  return {
    ...{ version: text, dev: version.dev !== undefined },
    ...{ notes: listed.body ?? "", url: listed.html_url ?? "" },
    ...{ at: listed.published_at ?? "", file: made, about },
  };
}

const order = (a: string, b: string): number => {
  const [left, right] = [readVersion(a), readVersion(b)];
  return left && right ? compareVersions(left, right) : 0;
};

/** The releases of a channel, newest first. */
export async function listReleases(channel: Channel): Promise<Release[]> {
  const listed = await read(listAddress());
  if (!Array.isArray(listed))
    throw new Error("GitHub's list of releases could not be read.");
  return listed
    .flatMap((one: Listed) => releaseOf(one) ?? [])
    .filter(({ dev }) => channel === "dev" || !dev)
    .sort((a, b) => order(b.version, a.version));
}

/** Whether `release` holds the commit that an app was built from here. The same commit too: that one is then left for it. */
async function holds(release: Release, commit: string): Promise<boolean> {
  const about = (await read(release.about.url)) as { commits?: string[] };
  return about.commits?.includes(commit.slice(0, 12)) === true;
}

/** The newest release of the channel, against what runs; undefined while the channel has none. */
export async function offered(
  channel: Channel,
  now: Pick<Package, "version" | "commit" | "release">,
): Promise<Offer | undefined> {
  const releases = await listReleases(channel);
  const [release] = releases;
  if (release === undefined) return undefined;
  // One that was built here has no version of its own: what it was built from tells.
  const newer = now.release
    ? order(release.version, now.version) > 0
    : await holds(release, now.commit);
  const missed =
    now.release && release.dev
      ? releases.filter(
          ({ dev, version }) => dev && order(version, now.version) > 0,
        )
      : [release];
  return {
    ...{ release, newer },
    notes:
      missed.length > 1
        ? missed
            .map(({ version, notes }) => `## ${version}\n\n${notes.trim()}`)
            .join("\n\n")
        : release.notes,
  };
}

const kindOf = (dev: boolean) => (dev ? "dev version" : "stable version");

/** What to say while the channel has no release. */
export const noneYet = (channel: Channel): string =>
  `There is no ${kindOf(channel === "dev")} yet.`;

/** What to say when the newest release is no update. */
export function noNewer(
  { release: { version, dev } }: Offer,
  now: Pick<Package, "version" | "release">,
): string {
  const kind = kindOf(dev);
  if (now.release)
    return now.version === version
      ? `Up to date. ${version} is the newest ${kind}.`
      : `Up to date. You run ${now.version}; the newest ${kind} is ${version}.`;
  return `Nothing newer for you. What runs here was built here, and has changes that ${version}, the newest ${kind}, does not have.`;
}
