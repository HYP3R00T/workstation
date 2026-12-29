// A conversation as the phone shows it: what was said, with the work between folded into one line.
import type { Item, Live, Text } from "@workstation/protocol";

export type Step = { id: string; words: string; failed: boolean };

export type Row =
  | {
      kind: "mine";
      id: string;
      text: string;
      /** Pictures and files it carried, in words. */
      carried?: string;
    }
  | {
      kind: "work";
      id: string;
      steps: readonly Step[];
      ms: number | undefined;
      /** It goes on now. */
      going: boolean;
    }
  | { kind: "answer"; id: string; text: string; cutItem?: number }
  | { kind: "note"; id: string; text: string }
  | { kind: "problem"; id: string; text: string };

const line = (text: string, most = 120): string => {
  const first = text.trim().split("\n")[0] ?? "";
  return first.length > most ? `${first.slice(0, most - 1)}…` : first;
};

const plain = (name: string): string => {
  const words = name
    .replace(/^mcp__/, "")
    .replace(/_+/g, " ")
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What tells most about a call, first found first. */
const TELLING = ["description", "title", "task", "path", "query", "url"];

/** A tool call in one line. Its arguments may be cut short, so they are not read as JSON. */
export function wordsOf(name: string, args: Text): string {
  for (const key of [...TELLING, "command"]) {
    const found = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(
      args.text,
    )?.[1];
    if (found === undefined || found === "") continue;
    const text = line(
      found.replace(/\\n[\s\S]*/, "").replace(/\\(["\\/])/g, "$1"),
    );
    return key === "description" || key === "command" || name === "ask_human"
      ? text
      : `${plain(name)}: ${key === "path" ? (text.split("/").at(-1) ?? text) : text}`;
  }
  return plain(name);
}

/** How long the answers in `items` were worked on. What two of them share counts once. */
function worked(items: readonly Item[]): number | undefined {
  const spans = items
    .flatMap((item) =>
      item.kind === "assistant" &&
      item.workStartedAt !== undefined &&
      item.workFinishedAt !== undefined
        ? [[item.workStartedAt, item.workFinishedAt] as const]
        : [],
    )
    .sort(([a], [b]) => a - b);
  if (spans.length === 0) return undefined;
  let total = 0;
  let through = 0;
  for (const [start, end] of spans) {
    total += Math.max(0, end - Math.max(start, through));
    through = Math.max(through, end);
  }
  return total;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const textIn = (item: Extract<Item, { kind: "assistant" }>) =>
  item.blocks.flatMap((block) =>
    block.type === "text" && block.text.text.trim() !== "" ? [block.text] : [],
  );

/** One answer with the work before it. `going`: it is still being worked on. */
function answerRows(items: readonly Item[], going: boolean): Row[] {
  const failed = new Set(
    items.flatMap((item) =>
      item.kind === "toolResult" && item.isError ? [item.callId] : [],
    ),
  );
  const last = items.findLast((item) => item.kind === "assistant");
  const final =
    last !== undefined && last.stopReason !== "toolUse" && !going
      ? last
      : undefined;
  const steps: Step[] = items.flatMap((item) => {
    if (item.kind === "user")
      return [{ id: `${item.id}`, words: line(item.text.text), failed: false }];
    if (item.kind !== "assistant") return [];
    return item.blocks.flatMap((block, index): Step[] => {
      const id = `${item.id}.${index}`;
      if (block.type === "toolCall")
        return [
          {
            id,
            words: wordsOf(block.name, block.arguments),
            failed: failed.has(block.callId),
          },
        ];
      return block.type === "text" && item !== final && block.text.text.trim()
        ? [{ id, words: line(block.text.text), failed: false }]
        : [];
    });
  });
  const first = items[0]?.id;
  const rows: Row[] = [];
  if (steps.length > 0 || going)
    rows.push({
      kind: "work",
      id: `w${first}`,
      steps,
      ms: worked(items),
      going,
    });
  if (final !== undefined) {
    const said = textIn(final);
    if (said.length > 0)
      rows.push({
        kind: "answer",
        id: `a${final.id}`,
        text: said.map(({ text }) => text).join("\n\n"),
        ...(said.some(({ truncated }) => truncated)
          ? { cutItem: final.id }
          : {}),
      });
    if (final.error !== undefined)
      rows.push({ kind: "problem", id: `e${final.id}`, text: final.error });
    else if (final.stopReason === "aborted")
      rows.push({ kind: "note", id: `e${final.id}`, text: "Stopped" });
  }
  return rows;
}

export function rowsOf(items: readonly Item[], live: Live): Row[] {
  const rows: Row[] = [];
  let work: Item[] = [];
  const flush = (going = false) => {
    if (work.length > 0) rows.push(...answerRows(work, going));
    work = [];
  };
  for (const item of items) {
    if (item.kind === "assistant" || item.kind === "toolResult") {
      work.push(item);
    } else if (item.kind === "note") {
      flush();
      const { projectUpdate: news } = item;
      if (news !== undefined)
        rows.push({
          kind: "note",
          id: `n${item.id}`,
          text: `${news.project}: ${news.summary}`,
        });
      else if (item.text.trim() !== "")
        rows.push({ kind: "note", id: `n${item.id}`, text: item.text });
    } else if (item.from !== undefined && item.from.trust !== "owner") {
      // What another agent or Core said belongs to the work. After an answer it starts the next.
      const last = work.findLast((one) => one.kind === "assistant");
      if (last !== undefined && last.stopReason !== "toolUse") flush();
      work.push(item);
    } else {
      flush();
      const carried = [
        item.images === undefined ? [] : [count(item.images, "picture")],
        item.files === undefined ? [] : [count(item.files.length, "file")],
      ].flat();
      rows.push({
        kind: "mine",
        id: `m${item.id}`,
        text: item.text.text,
        ...(carried.length === 0 ? {} : { carried: carried.join(", ") }),
      });
    }
  }
  const last = work.findLast((item) => item.kind === "assistant");
  const done = last !== undefined && last.stopReason !== "toolUse";
  flush(live.busy && !done);
  if (live.busy && rows.at(-1)?.kind !== "work")
    rows.push({
      kind: "work",
      id: "now",
      steps: [],
      ms: undefined,
      going: true,
    });
  if (live.failure !== undefined && rows.at(-1)?.kind !== "problem")
    rows.push({
      kind: "problem",
      id: "failure",
      text: live.failure.detail ?? "It stopped without an answer.",
    });
  return rows;
}
