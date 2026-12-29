// Claude Code: its command and the Code tab of the Claude app keep one file per session in ~/.claude/projects. Sessions
// that a program started are left out, and so are Workstation's own: they are in Workstation already.
import { join } from "node:path";
import {
  files,
  holds,
  type Line,
  lines,
  moment,
  type Reader,
  record,
  remembered,
  type Said,
  string,
  textOf,
  without,
} from "./reader.ts";

const FILE = /^([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/;
/** What Claude Code adds to a message, and what a command of its own printed. */
const ADDED = [
  "system-reminder",
  "command-message",
  "command-name",
  "local-command-stdout",
  "local-command-stderr",
  "local-command-caveat",
  "ide_opened_file",
  "ide_selection",
  "bash-stdout",
  "bash-stderr",
  "attachment",
  "artifact-view-context",
];
/** Messages that others wrote: other sessions, Core, or Claude Code itself. */
const NOT_THEIRS =
  /^(?:<(?:relay|coordinator-relay|task-notification|teammate-message|message)\b|\[Request interrupted)/;

const CODES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};
const plain = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, tens, hex, name) =>
    name !== undefined
      ? (CODES[name] ?? all)
      : String.fromCodePoint(Number.parseInt(tens ?? hex, tens ? 10 : 16)),
  );

/** What the owner wrote in one line of the file. A project's thread wraps their messages, and repeats them. */
function* owners(line: Line): Generator<{ text: string; at?: number }> {
  const rows = Array.isArray(line.hearthRelayRows) ? line.hearthRelayRows : [];
  for (const row of rows.map(record))
    if (row.author_kind === "owner")
      yield { text: string(row.text) ?? "", at: moment(row.written_at) };
  const origin = record(line.origin).kind;
  if (rows.length > 0 || (origin !== undefined && origin !== "human")) return;
  const all = textOf(record(line.message).content);
  if (/<wake\b/.test(all.slice(0, 2000))) {
    for (const [, text] of all.matchAll(
      /<message trigger=[^>]*>([\s\S]*?)<\/message>/g,
    ))
      yield { text: plain(text ?? "") };
    return;
  }
  const text = without(all, ADDED)
    .replace(/<\/?(?:command-args|bash-input)>/g, "")
    .trim();
  if (!NOT_THEIRS.test(text)) yield { text };
}

/** Where a session began; undefined for one that no person started. */
const begin = remembered(async (path: string): Promise<Line | undefined> => {
  const look = (line: string) => line.includes('"entrypoint"');
  for await (const { line } of lines(path, look))
    if (line.timestamp !== undefined)
      return String(line.entrypoint).startsWith("sdk") ? undefined : line;
  return undefined;
});

export function claudeCode(home: string): Reader {
  const folder = join(home, "projects");
  return {
    program: "claude-code",
    there: () => holds(folder),
    async talks(since) {
      const found = await files(folder, 1, (name) => FILE.test(name), since);
      const talks = await Promise.all(
        found.map(async ({ path, name, stats }) => {
          const head = await begin(path);
          return head === undefined
            ? []
            : [
                {
                  program: "claude-code" as const,
                  id: FILE.exec(name)?.[1] ?? "",
                  path,
                  startedAt: moment(head.timestamp),
                  changedAt: stats.mtimeMs,
                  folder: string(head.cwd),
                },
              ];
        }),
      );
      return talks.flat();
    },
    async *said({ path }): AsyncGenerator<Said> {
      const look = (line: string) =>
        line.includes('"type":"user"') || line.includes('"type":"assistant"');
      for await (const { line, number } of lines(path, look)) {
        if (line.isSidechain === true || line.isCompactSummary === true)
          continue;
        const at = moment(line.timestamp);
        if (line.type === "assistant") {
          const text = textOf(record(line.message).content).trim();
          if (text !== "")
            yield { who: "agent", at, text, place: String(number) };
          continue;
        }
        // A tool's result comes as the owner's message too, but has no text of its own.
        const relayed = Array.isArray(line.hearthRelayRows);
        if (line.type !== "user" || (line.isMeta === true && !relayed))
          continue;
        let nth = 0;
        for (const { text, at: written } of owners(line)) {
          nth += 1;
          if (text.trim() !== "")
            yield {
              who: "owner",
              at: written || at,
              text: text.trim(),
              place: nth === 1 ? String(number) : `${number}.${nth}`,
            };
        }
      }
    },
  };
}
