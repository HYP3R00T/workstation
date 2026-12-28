// What the `trace` tool shows of what did not go well: steps that failed or were held back, with why and what came after,
// and the questions put to the person, with their answers. An agent learns from it what to do otherwise next time.
import type { RecordEntry } from "@workstation/protocol";
import type { AskedQuestion } from "../../../base/storage/asked.ts";
import type { RunRecord, Trouble } from "../../../base/storage/run-record.ts";
import { took, when } from "../../../models/engine/trace.ts";

type Look = {
  query?: string | undefined;
  before?: number | undefined;
  count: number;
  in: (id: number) => boolean;
};

const DAYS = 30;
const MOST_TOOLS = 12;
const block = (text: string, most: number) => {
  const cut =
    text.length > most
      ? `${text.slice(0, most / 3)}\n…\n${text.slice((-most * 2) / 3)}`
      : text;
  return `\n    ${cut.replaceAll("\n", "\n    ")}`;
};

/** How long, in words that also fit a question left over night. */
const long = (ms: number): string => {
  const minutes = Math.round(ms / 60_000);
  return minutes < 1
    ? took(ms)
    : minutes < 120
      ? `${minutes} minutes`
      : minutes < 48 * 60
        ? `${Math.round(minutes / 60)} hours`
        : `${Math.round(minutes / 60 / 24)} days`;
};

/** Which tools go wrong most, and what holds steps back most, in one line each. */
function totals(record: RunRecord, may: Look["in"]): string {
  const tools = new Map<string, { calls: number; wrong: number }>();
  const guards = new Map<string, number>();
  for (const row of record.tally(Date.now() - DAYS * 24 * 60 * 60_000)) {
    if (!may(row.conversation)) continue;
    const tool = tools.get(row.tool) ?? { calls: 0, wrong: 0 };
    tool.calls += row.calls;
    if (row.outcome !== "done") tool.wrong += row.calls;
    tools.set(row.tool, tool);
    if (row.heldBy !== null)
      guards.set(row.heldBy, (guards.get(row.heldBy) ?? 0) + row.calls);
  }
  const wrong = [...tools]
    .filter(([, { wrong }]) => wrong > 0)
    .sort(([, a], [, b]) => b.wrong - a.wrong)
    .slice(0, MOST_TOOLS)
    .map(([tool, { calls, wrong }]) => `${tool} ${wrong} of ${calls}`);
  const held = [...guards]
    .sort(([, a], [, b]) => b - a)
    .map(([guard, calls]) => `${guard} ${calls}`);
  return [
    `Calls that did not come to their end in ${DAYS} days: ${wrong.join(", ") || "none"}.`,
    ...(held.length === 0 ? [] : [`Held back by: ${held.join(", ")}.`]),
  ].join("\n");
}

function showTrouble(entry: RecordEntry, record: RunRecord): string {
  const after = record.workedAfter(entry);
  const facts = [
    `${entry.id}  ${when(entry.at)}  ${entry.who}${entry.conversationId === undefined ? "" : ` (conversation ${entry.conversationId})`}`,
    entry.helper === undefined ? undefined : `helper ${entry.helper}`,
    entry.tool,
    entry.outcome,
    entry.heldBy === undefined ? undefined : `held back by ${entry.heldBy}`,
    entry.asked === undefined ? undefined : `asked by ${entry.asked}`,
  ].filter((fact) => fact !== undefined);
  return [
    facts.join("  "),
    `${block(entry.text, 600).slice(1)}`,
    entry.why === undefined
      ? "  Why: not kept, it is from before reasons were. Its run may say."
      : `  Why:${block(entry.why, 900)}`,
    after === undefined
      ? "  No later call of this tool worked there within an hour."
      : `  The next ${entry.tool} there that worked, ${long(after.at - entry.at)} later:${block(after.text, 200)}`,
  ].join("\n");
}

export function showTroubles(
  record: RunRecord,
  trouble: Trouble,
  look: Look,
): string {
  const { entries, more } = record.find({ ...look, trouble });
  return [
    totals(record, look.in),
    ...(entries.length === 0 ? ["Nothing found."] : []),
    ...entries.map((entry) => showTrouble(entry, record)),
    ...(more ? [`There are older ones: before ${entries.at(-1)?.id}.`] : []),
  ].join("\n");
}

const ENDED: Record<AskedQuestion["outcome"], string> = {
  answered: "answered",
  declined: "declined",
  discuss: "answered in the chat instead",
  expired: "never answered: the work stopped or went on",
  superseded: "never answered: a newer question took its place",
};

export function showAsked(record: RunRecord, look: Look): string {
  const found = record.asked.find(look);
  if (found.length === 0) return "Nothing found.";
  return [
    ...found.map((item) =>
      [
        `${item.id}  ${when(item.at)}  ${item.who} (conversation ${item.conversation})  ${ENDED[item.outcome]} after ${long(item.ended - item.at)}${item.saved ? ", set aside for later first" : ""}${block(item.text, 1500)}`,
        ...(item.answer === undefined
          ? []
          : [`  Answer:${block(item.answer, 600)}`]),
        ...(item.note === undefined
          ? []
          : [`  Their note:${block(item.note, 600)}`]),
      ].join("\n"),
    ),
    ...(found.length === look.count
      ? [`Older ones: before ${found.at(-1)?.id}.`]
      : []),
  ].join("\n");
}
