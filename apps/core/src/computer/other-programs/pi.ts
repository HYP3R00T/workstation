// pi: one file per session in ~/.pi/agent/sessions, a folder for each folder it ran in.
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
} from "./reader.ts";

const FILE = /_([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/;

const begin = remembered(async (path: string): Promise<Line | undefined> => {
  for await (const { line } of lines(path))
    return line.type === "session" ? line : undefined;
  return undefined;
});

export function pi(home: string): Reader {
  const folder = join(home, "sessions");
  return {
    program: "pi",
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
                  program: "pi" as const,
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
    async *said({ path }) {
      for await (const { line, number } of lines(path)) {
        const message = record(line.message);
        if (message.role !== "user" && message.role !== "assistant") continue;
        const text = textOf(message.content).trim();
        if (text !== "")
          yield {
            who: message.role === "user" ? "owner" : "agent",
            at: moment(line.timestamp),
            text,
            place: String(number),
          };
      }
    },
  };
}
