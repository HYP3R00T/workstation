// Versions as releases have them: `0.2.0`, and `0.2.0-beta.3` for the ones before it.

export type Version = {
  /** Major, minor and patch. */
  core: readonly [number, number, number];
  /** Which one of those before `core`; undefined for `core` itself. */
  beta: number | undefined;
};

/** What a version says, or undefined for anything else. */
export function readVersion(text: string): Version | undefined {
  const found = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(text);
  if (found === null) return undefined;
  const [major = 0, minor = 0, patch = 0] = found.slice(1, 4).map(Number);
  return {
    core: [major, minor, patch],
    beta: found[4] === undefined ? undefined : Number(found[4]),
  };
}

export const versionText = ({ core, beta }: Version): string =>
  `${core.join(".")}${beta === undefined ? "" : `-beta.${beta}`}`;

/** Below 0 when `a` comes before `b`: a beta comes before the version it leads to. */
export function compareVersions(a: Version, b: Version): number {
  for (const at of [0, 1, 2] as const)
    if (a.core[at] !== b.core[at]) return a.core[at] - b.core[at];
  if (a.beta === b.beta) return 0;
  if (a.beta === undefined) return 1;
  if (b.beta === undefined) return -1;
  return a.beta - b.beta;
}
