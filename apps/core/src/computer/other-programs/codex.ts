// Codex: its command, its app and its editor extensions keep one file per thread in ~/.codex/sessions, older ones packed.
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
  string,
  textOf,
  without,
} from "./reader.ts";

const FILE = /^rollout-.*?([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl(\.zst)?$/;
const SAID = /"(?:UserMessage|AgentMessage|user_message|agent_message)"/;

/** Codex puts what goes with a message before it, under a heading of its own. */
const REQUEST = /^# [\s\S]*?\n## My request(?: for Codex)?:?\s*\n/;
const ADDED = ["in-app-browser-context", "environment_context"];

const own = (text: string) =>
  without(text.trimStart(), ADDED).replace(REQUEST, "").trim();

/** The thread's first line; undefined for one that no person started: a helper's, a review's or a script's. */
const begin = remembered(async (path: string): Promise<Line | undefined> => {
  for await (const { line } of lines(path)) {
    const head = record(line.payload);
    const started = string(head.thread_source);
    return typeof head.source === "string" &&
      head.source !== "exec" &&
      head.originator !== "codex_exec" &&
      !/subagent|review|agent_created/.test(started ?? "")
      ? head
      : undefined;
  }
  return undefined;
});

export function codex(home: string): Reader {
  const folders = ["sessions", "archived_sessions"].map((name) =>
    join(home, name),
  );
  return {
    program: "codex",
    there: async () => (await Promise.all(folders.map(holds))).includes(true),
    async talks(since) {
      const found = await Promise.all(
        folders.map((folder) =>
          files(folder, 3, (name) => FILE.test(name), since),
        ),
      );
      // A thread that is being packed is there twice for a moment.
      const byId = new Map(
        found.flat().map((file) => [FILE.exec(file.name)?.[1] ?? "", file]),
      );
      const talks = await Promise.all(
        [...byId].map(async ([id, { path, stats }]) => {
          const head = await begin(path);
          return head === undefined
            ? []
            : [
                {
                  program: "codex" as const,
                  id,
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
    async *said({ path }) {
      const look = (line: string) => SAID.test(line.slice(0, 400));
      for await (const { line, number } of lines(path, look)) {
        if (line.type !== "event_msg") continue;
        const event = record(line.payload);
        const item = record(event.item);
        const kind = event.type === "item_completed" ? item.type : event.type;
        const owner = kind === "UserMessage" || kind === "user_message";
        if (
          (!owner && kind !== "AgentMessage" && kind !== "agent_message") ||
          item.phase === "commentary"
        )
          continue;
        const text = own(string(event.message) ?? textOf(item.content));
        if (text !== "")
          yield {
            who: owner ? "owner" : "agent",
            at: moment(line.timestamp),
            text,
            place: String(number),
          };
      }
    },
  };
}
