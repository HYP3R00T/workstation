// What commits say of a version, by the Conventional Commits rules: which number it raises, and its notes. A release is
// made by them (scripts/release.ts), and so is what an update from the source says (source-version.ts).
import type { Version } from "../shared/version.ts";

/** 0.1.0 came before there were releases, so it has no tag. */
export const FIRST = { version: "0.1.0", commit: "6d12025" };

export type Commit = { hash: string; subject: string; body: string };
type Kind = {
  type: string;
  scope: string | undefined;
  text: string;
  breaking: boolean;
};

/** A subject by the Conventional Commits rules; one that is not written so has no type. */
export function kindOf({ subject, body }: Omit<Commit, "hash">): Kind {
  const found = /^(\w+)(?:\(([^)]+)\))?(!)?: (.+)$/.exec(subject);
  return {
    type: found?.[1]?.toLowerCase() ?? "",
    scope: found?.[2],
    text: found?.[4] ?? subject,
    breaking: found?.[3] === "!" || /^BREAKING[ -]CHANGE: /m.test(body),
  };
}

/** These change nothing in the app. */
const NOT_IN_APP = new Set(["docs", "test", "ci", "chore", "style"]);
export const changesApp = (commit: Commit): boolean => {
  const { type, breaking } = kindOf(commit);
  return breaking || !NOT_IN_APP.has(type);
};

/** The version after `stable` that these commits, all since it, call for. Before 1.0 nothing raises the first number. */
export function after(stable: Version, commits: readonly Commit[]): Version {
  const [major, minor, patch] = stable.core;
  const kinds = commits.map(kindOf);
  const core = kinds.some(({ breaking }) => breaking)
    ? major === 0
      ? ([0, minor + 1, 0] as const)
      : ([major + 1, 0, 0] as const)
    : kinds.some(({ type }) => type === "feat")
      ? ([major, minor + 1, 0] as const)
      : ([major, minor, patch + 1] as const);
  return { core, beta: undefined };
}

/** What commits newly let agents, studios or programs do, as their `Allows:` lines say it. */
const allowsOf = ({ body }: Commit): string[] =>
  [...body.matchAll(/^Allows: *(.+)$/gm)]
    .map(([, line = ""]) => line.trim())
    .filter((line) => !/^nothing\b/i.test(line));

/** On GitHub `@name` calls that person, and `<` begins HTML. */
const plain = (text: string): string =>
  text.replaceAll("@", "@\u200b").replaceAll("<", "&lt;");

/** The notes of a release: what changed for who uses it, newest first in each part. */
export function notesOf(commits: readonly Commit[]): string {
  const all = commits.map((commit) => ({ commit, ...kindOf(commit) }));
  const line = ({ commit, scope, text }: (typeof all)[number]) =>
    `- ${scope === undefined ? "" : `**${plain(scope)}:** `}${plain(text)} (${commit.hash.slice(0, 7)})`;
  const part = (title: string, lines: readonly string[]) =>
    lines.length === 0 ? [] : [`### ${title}\n\n${lines.join("\n")}`];
  const of = (type: string) =>
    all.filter((one) => one.type === type && !one.breaking).map(line);
  const parts = [
    ...part(
      "What it newly allows",
      commits.flatMap(allowsOf).map((text) => `- ${plain(text)}`),
    ),
    ...part("Breaking changes", all.filter((one) => one.breaking).map(line)),
    ...part("Added", of("feat")),
    ...part("Fixed", of("fix")),
    ...part("Faster", of("perf")),
  ];
  return parts.length === 0
    ? "Changes inside only.\n"
    : `${parts.join("\n\n")}\n`;
}

/** What `git log` is asked for, for readLog: without merges, newest first. */
export const LOG = ["--no-merges", "--format=%H%x1f%s%x1f%b%x1e"];

export const readLog = (said: string): Commit[] =>
  said.split("\x1e").flatMap((one) => {
    const [hash = "", subject = "", body = ""] = one.trim().split("\x1f");
    return hash === "" ? [] : [{ hash, subject, body }];
  });
