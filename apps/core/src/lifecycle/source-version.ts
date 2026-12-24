// What a version built here from the source is called, and what is new in it. No release has it, so nothing keeps its
// number: the commits give the same one each time, `0.2.0-dev.352`, the version they lead to and how many they are.
import {
  compareVersions,
  readVersion,
  versionText,
} from "../shared/version.ts";
import { git } from "../worktrees/checkouts.ts";
import { after, FIRST, LOG, notesOf, readLog } from "./changes.ts";

/** Undefined where it cannot be told, as without the commit that the count begins at. */
export async function sourceVersion(
  repo: string,
  commit: string,
): Promise<string | undefined> {
  try {
    const tags = await git(repo, ["tag", "--list", "v*", "--merged", commit]);
    const stable = tags
      .split("\n")
      .flatMap((tag) => readVersion(tag.slice(1)) ?? [])
      .filter(({ beta }) => beta === undefined)
      .sort(compareVersions)
      .at(-1);
    const from = stable ?? readVersion(FIRST.version);
    if (from === undefined) return undefined;
    const since = `${stable === undefined ? FIRST.commit : `v${versionText(stable)}`}..${commit}`;
    const count = Number(await git(repo, ["rev-list", "--count", since]));
    if (count === 0) return versionText(from);
    const commits = readLog(await git(repo, ["log", ...LOG, since]));
    return `${versionText(after(from, commits))}-dev.${count}`;
  } catch {
    return undefined;
  }
}

/** What `commit` brings to a version made from `now`, in Markdown; undefined when `now` is not there any more. */
export const sourceNotes = (
  repo: string,
  now: string,
  commit: string,
): Promise<string | undefined> =>
  git(repo, ["log", ...LOG, `${now}..${commit}`]).then(
    (said) => notesOf(readLog(said)),
    () => undefined,
  );
