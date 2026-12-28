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

const LEVELS = ["patch", "minor", "major"] as const;
export type Level = (typeof LEVELS)[number];

function raise({ core: [major, minor, patch] }: Version, level: Level) {
  const core = {
    patch: [major, minor, patch + 1],
    minor: [major, minor + 1, 0],
    major: [major + 1, 0, 0],
  }[level] as [number, number, number];
  return { core, dev: undefined } satisfies Version;
}

/** Came before there were releases, so no tag and no release names it. */
export const FIRST = "0.1.0";

/** The newest of the versions that are out, and the newest stable one. Tags may have the `v` before them. */
export function newestOf(released: string[]): {
  newest: Version;
  stable: Version;
} {
  const all = [FIRST, ...released]
    .flatMap((text) => readVersion(text.replace(/^v/, "")) ?? [])
    .sort(compareVersions);
  const [newest, stable] = [
    all.at(-1),
    all.findLast(({ dev }) => dev === undefined),
  ];
  if (newest === undefined || stable === undefined)
    throw new Error("There is no version.");
  return { newest, stable };
}

/** The dev version after `newest`: the next one of its count, or the first one of the next patch after a stable version. */
export const nextDev = (newest: Version): Version =>
  newest.dev === undefined
    ? { ...raise(newest, "patch"), dev: 1 }
    : { ...newest, dev: newest.dev + 1 };

export type StableChoice = {
  level: Level;
  version: string;
  /** The changes since the last stable version call for this one. */
  suggested: boolean;
};

/**
 * Which number the changes call for, by the headings that cliff.toml gives the notes. Before 1.0 a breaking change raises
 * the middle one.
 */
export function calledFor(notes: string, last: Version): Level {
  if (/^### Breaking changes$/m.test(notes))
    return last.core[0] === 0 ? "minor" : "major";
  return /^### Added$/m.test(notes) ? "minor" : "patch";
}

/**
 * What the dev version `newest` may be called as the stable version after `last`. None that is lower than `newest`: who
 * has that one would never be offered it. `level` is what the changes call for: when that would be lower, the next one is
 * suggested.
 */
export function stableChoices(
  last: Version,
  newest: Version,
  level: Level = "patch",
): StableChoice[] {
  const choices = LEVELS.flatMap((level) => {
    const next = raise(last, level);
    return compareVersions(last, newest) < 0 &&
      compareVersions(next, newest) > 0
      ? [{ level, version: versionText(next) }]
      : [];
  });
  const suggested = choices.find(
    (one) => LEVELS.indexOf(one.level) >= LEVELS.indexOf(level),
  );
  return choices.map((one) => ({ ...one, suggested: one === suggested }));
}
