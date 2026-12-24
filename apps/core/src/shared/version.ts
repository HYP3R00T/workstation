// Versions as releases have them: `0.2.0`, and `0.2.0-dev.3` for the ones before it.

export type Version = {
  /** Major, minor and patch. */
  core: readonly [number, number, number];
  /** Which one of the dev versions before `core`; undefined for `core` itself, a stable version. */
  dev: number | undefined;
};

/** What a version says, or undefined for anything else. */
export function readVersion(text: string): Version | undefined {
  const found = /^(\d+)\.(\d+)\.(\d+)(?:-dev\.(\d+))?$/.exec(text);
  if (found === null) return undefined;
  const [major = 0, minor = 0, patch = 0] = found.slice(1, 4).map(Number);
  return {
    core: [major, minor, patch],
    dev: found[4] === undefined ? undefined : Number(found[4]),
  };
}

export const versionText = ({ core, dev }: Version): string =>
  `${core.join(".")}${dev === undefined ? "" : `-dev.${dev}`}`;

/** Below 0 when `a` comes before `b`: a dev version comes before the version it leads to. */
export function compareVersions(a: Version, b: Version): number {
  for (const at of [0, 1, 2] as const)
    if (a.core[at] !== b.core[at]) return a.core[at] - b.core[at];
  if (a.dev === b.dev) return 0;
  if (a.dev === undefined) return 1;
  if (b.dev === undefined) return -1;
  return a.dev - b.dev;
}

export const LEVELS = ["patch", "minor", "major"] as const;
export type Level = (typeof LEVELS)[number];

export function raise({ core: [major, minor, patch] }: Version, level: Level) {
  const core = {
    patch: [major, minor, patch + 1],
    minor: [major, minor + 1, 0],
    major: [major + 1, 0, 0],
  }[level] as [number, number, number];
  return { core, dev: undefined } satisfies Version;
}

export type StableChoice = {
  level: Level;
  version: string;
  /** Its number is the one that the commits call for, which the dev versions have. */
  suggested: boolean;
};

/**
 * What the dev version `newest` may be called as the stable version after `last`. None that is lower than `newest`: who
 * has that one would never be offered it.
 */
export const stableChoices = (last: Version, newest: Version): StableChoice[] =>
  LEVELS.flatMap((level) => {
    const next = raise(last, level);
    return compareVersions(last, newest) < 0 &&
      compareVersions(next, newest) > 0
      ? [
          {
            ...{ level, version: versionText(next) },
            suggested: next.core.join() === newest.core.join(),
          },
        ]
      : [];
  });
