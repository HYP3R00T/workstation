// Antigravity: the conversations themselves are in a form of its own, but the table it searches in has their text. It
// knows the day of a whole conversation only, so its messages stand a moment before the last change, one after another.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { type Reader, record, type Said, string } from "./reader.ts";

const FILES = ["antigravity", "antigravity-cli"].map((name) =>
  join(name, "conversation_summaries.db"),
);

/** The messages of one conversation fit into this, a thousandth of a second for each. */
const SPAN_MS = 60_000;

/** Asks one of its tables. A version that keeps them another way gives nothing. */
function ask(path: string, sql: string, ...values: (string | number)[]) {
  if (!existsSync(path)) return [];
  let table: DatabaseSync | undefined;
  try {
    table = new DatabaseSync(path, { readOnly: true });
    return table
      .prepare(sql)
      .all(...values)
      .map(record);
  } catch {
    return [];
  } finally {
    table?.close();
  }
}

function folderOf(uris: unknown): string | undefined {
  const [first] = /file:\/\/[^"\s,\]]+/.exec(String(uris)) ?? [];
  try {
    return first === undefined ? undefined : fileURLToPath(first);
  } catch {
    return undefined;
  }
}

/** Its times are such as `2026-01-31 09:30:00.123456789+05:30`; one it does not know is in the year 1. */
function dayOf(value: unknown): number {
  const [, day, time, zone] =
    /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\S*? ?([+-]\d\d:\d\d)$/.exec(
      String(value),
    ) ?? [];
  const at = Date.parse(`${day}T${time}${zone}`);
  return Number.isNaN(at) ? 0 : Math.max(at, 0);
}

/** Splits the text of several steps, given where each begins: `[[step, byte], …]`. */
function steps(
  body: unknown,
  offsets: unknown,
): { step: number; text: string }[] {
  const bytes = Buffer.from(string(body) ?? "");
  let starts: [number, number][] = [];
  try {
    starts = JSON.parse(Buffer.from((offsets ?? "") as string).toString());
  } catch {
    return [];
  }
  return starts.map(([step, from], at) => ({
    step,
    text: bytes
      .subarray(from, starts[at + 1]?.[1])
      .toString()
      .trim(),
  }));
}

export function antigravity(home: string): Reader {
  const paths = FILES.map((name) => join(home, name));
  return {
    program: "antigravity",
    there: async () => paths.some((path) => existsSync(path)),
    async talks(since) {
      return paths.flatMap((path) =>
        ask(
          path,
          `SELECT s.conversation_id AS id, s.title, s.workspace_uris AS uris, s.last_modified_time AS changed,
             CAST(f.last_modified_time AS INTEGER) / 1000000 AS indexed
           FROM conversation_summaries s
           LEFT JOIN conversations_fts f ON f.conversation_id = s.conversation_id AND f.chunk_index = -1
           WHERE coalesce(s.parent_conversation_id, '') = ''`,
        ).flatMap(({ id, title, uris, changed, indexed }) => {
          const at = dayOf(changed) || Number(indexed) || 0;
          return at <= since
            ? []
            : [
                {
                  program: "antigravity" as const,
                  id: String(id),
                  path,
                  startedAt: at - SPAN_MS,
                  changedAt: at,
                  folder: folderOf(uris),
                  title: string(title),
                },
              ];
        }),
      );
    },
    async *said({ path, id, changedAt }) {
      const said: (Said & { step: number })[] = ask(
        path,
        `SELECT user_body, user_step_byte_offsets AS user_at, agent_body, agent_step_byte_offsets AS agent_at
         FROM conversations_fts WHERE conversation_id = ? AND chunk_index >= 0`,
        id,
      ).flatMap((part) =>
        (["owner", "agent"] as const).flatMap((who) =>
          (who === "owner"
            ? steps(part.user_body, part.user_at)
            : steps(part.agent_body, part.agent_at)
          ).map(({ step, text }) => ({
            ...{ who, step, text, at: changedAt },
            place: String(step),
          })),
        ),
      );
      const spoken = said
        .filter(({ text }) => text !== "")
        .sort((a, b) => a.step - b.step);
      for (const [nth, { step: _, ...one }] of spoken.entries())
        yield {
          ...one,
          at: changedAt - Math.min(SPAN_MS, spoken.length - 1 - nth),
        };
    },
  };
}
