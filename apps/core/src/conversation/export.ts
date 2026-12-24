// A conversation as one Markdown document: the messages, the answers and what was shown on cards, with the tools an
// answer used named on a line. What tools printed and what the agent thought stay out: they are long, and most likely
// to hold what should not leave this computer.
import { CARD_TOOL, Card, type Item } from "@workstation/protocol";

type Assistant = Extract<Item, { kind: "assistant" }>;
type Call = Extract<Assistant["blocks"][number], { type: "toolCall" }>;

const cell = (value: string | number | null) =>
  String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\s*\n\s*/g, " ");

const table = (
  columns: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
) =>
  [columns, columns.map(() => "---"), ...rows]
    .map((row) => `| ${row.map(cell).join(" | ")} |`)
    .join("\n");

function cardText(card: Card): string {
  const title = `**${card.title}**`;
  switch (card.kind) {
    case "table":
      return `${title}\n\n${table(card.columns, card.rows)}`;
    case "chart":
      return `${title}${card.unit === undefined ? "" : ` (${card.unit})`}\n\n${table(
        ["", ...card.series.map((series) => series.name)],
        card.labels.map((label, at) => [
          label,
          ...card.series.map((series) => series.values[at] ?? null),
        ]),
      )}`;
    case "checklist":
    case "buttons":
      return `${title}\n\n${card.items.map((item) => `- ${item.label}`).join("\n")}`;
    case "html":
      return `${title}\n\n*A small page, shown in the chat only.*`;
  }
}

function argumentsOf(call: Call): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(call.arguments.text);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const quoted = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");

const pictures = (item: { id: number; images?: number | undefined }) =>
  Array.from(
    { length: item.images ?? 0 },
    (_, n) => `![Picture](picture:${item.id}/${n})`,
  );

/**
 * The document. A picture is `![Picture](picture:<message>/<n>)`, for whoever saves it to put in or leave out. `agent`
 * is what the answers are headed with.
 */
export function conversationMarkdown(
  title: string,
  agent: string,
  items: readonly Item[],
): string {
  const answers = new Map(
    items.flatMap((item) =>
      item.kind === "toolResult" ? [[item.callId, item] as const] : [],
    ),
  );
  const parts: string[] = [`# ${title}`];
  let speaker = "";
  const says = (who: string, ...texts: string[]) => {
    const said = texts.filter((text) => text.trim() !== "");
    if (said.length === 0) return;
    if (who !== speaker) parts.push(`## ${who}`);
    speaker = who;
    parts.push(...said);
  };
  for (const item of items) {
    if (item.kind === "user") {
      const who =
        item.from === undefined || item.from.trust === "owner"
          ? "You"
          : (item.from.source.name ?? "Workstation");
      // Two messages in a row are two messages.
      speaker = "";
      says(
        who,
        item.text.text,
        ...pictures(item),
        ...(item.files ?? []).map(
          (file) => `*File: ${file.split("/").at(-1) ?? file}*`,
        ),
      );
    } else if (item.kind === "note") {
      parts.push(`*${item.text}*`);
      speaker = "";
    } else if (item.kind === "assistant") {
      const used: string[] = [];
      for (const block of item.blocks) {
        if (block.type === "text") says(agent, block.text.text);
        if (block.type !== "toolCall") continue;
        const card =
          block.name === CARD_TOOL
            ? Card.safeParse(argumentsOf(block))
            : undefined;
        if (card?.success === true) says(agent, cardText(card.data));
        else if (block.name === "ask_human") {
          const asked = argumentsOf(block).title;
          const answer = answers.get(block.callId)?.output.text;
          says(
            agent,
            `**${typeof asked === "string" ? asked : "A question"}**`,
            answer === undefined ? "" : quoted(answer),
          );
        } else used.push(block.name);
      }
      if (used.length > 0) says(agent, `*Used ${used.join(", ")}*`);
      if (item.error !== undefined) says(agent, `*Failed: ${item.error}*`);
    } else {
      says(agent, ...pictures(item));
    }
  }
  return `${parts.join("\n\n")}\n`;
}
