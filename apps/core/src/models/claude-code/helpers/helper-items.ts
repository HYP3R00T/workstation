// A helper's saved session as the items a chat shows. Claude Code writes a line for each message, and for an answer
// one line for each of its blocks.
import {
  type AssistantBlock,
  type Item,
  provenance,
} from "@workstation/protocol";
import { clip, PREVIEW_CHARS } from "../../engine/mapping.ts";
import { shownAs } from "../session/names.ts";
import { textIn } from "../session/transcript.ts";

type Block = {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
};

type Line = {
  type?: string;
  timestamp?: string;
  isCompactSummary?: boolean;
  origin?: { kind?: string };
  message?: { id?: string; content?: unknown; stop_reason?: string | null };
};

const STOPS: Record<string, string> = {
  end_turn: "stop",
  stop_sequence: "stop",
  max_tokens: "length",
};

/** A message sent to it later, without the words Claude Code puts around it. */
const sent = (text: string): string =>
  text
    .replace(/^The coordinator sent a message while you were working:\n/, "")
    .replace(/\n\nAddress this before completing your current task\.\s*$/, "");

type Answer = Extract<Item, { kind: "assistant" }>;
type Place = { id: number; at: number };

/** A helper's saved session as items; an item's number comes from its line in the file, so it stays. `whole`: those not to cut short. */
export function helperItems(
  saved: string,
  mask: (text: string) => string,
  whole: ReadonlySet<number> = new Set(),
): Item[] {
  const reader = new Reader(mask, whole);
  for (const [index, row] of saved.split("\n").entries()) {
    if (!/"type":"(user|assistant)"/.test(row)) continue;
    let line: Line;
    try {
      line = JSON.parse(row) as Line;
    } catch {
      // The last line may be half written.
      continue;
    }
    // A line can hold several results, each an item of its own.
    reader.read(line, index * 100 + 1);
  }
  return reader.items.filter(
    (item) => item.kind !== "assistant" || item.blocks.length > 0,
  );
}

class Reader {
  readonly items: Item[] = [];
  readonly #mask: (text: string) => string;
  readonly #whole: ReadonlySet<number>;
  readonly #calls = new Map<string, { name: string; at: number }>();
  #last: { id: string; item: Answer } | undefined;
  /** When what came before was done, so that an answer's time counts from there. */
  #before = 0;

  constructor(mask: (text: string) => string, whole: ReadonlySet<number>) {
    this.#mask = mask;
    this.#whole = whole;
  }

  read(line: Line, id: number): void {
    const { message, type } = line;
    if (message === undefined || line.isCompactSummary === true) return;
    if (type !== "user" && type !== "assistant") return;
    const at = Date.parse(line.timestamp ?? "") || this.#before;
    const { content } = message;
    const blocks = Array.isArray(content) ? (content as Block[]) : [];
    if (type === "user") {
      this.#last = undefined;
      const results = blocks.filter((block) => block.type === "tool_result");
      this.#addResults(results, { id, at });
      // Everything else is what Claude Code tells it for itself.
      if (
        results.length === 0 &&
        (this.items.length === 0 || line.origin?.kind === "coordinator")
      )
        this.#addSaid(textIn(content), id);
    } else this.#addAnswer(message, blocks, { id, at });
    this.#before = at;
  }

  #cut(id: number, text: string, most: number) {
    return clip(this.#mask(text), this.#whole.has(id) ? undefined : most);
  }

  #addResults(results: readonly Block[], { id, at }: Place): void {
    for (const [nth, block] of results.entries()) {
      const callId = block.tool_use_id ?? "";
      const call = this.#calls.get(callId);
      if (call === undefined) continue;
      this.items.push({
        kind: "toolResult",
        id: id + nth,
        callId,
        name: call.name,
        isError: block.is_error === true,
        output: this.#cut(
          id + nth,
          textIn(block.content),
          PREVIEW_CHARS.output,
        ),
        durationMs: Math.max(0, at - call.at),
      });
    }
  }

  #addSaid(text: string, id: number): void {
    if (text === "") return;
    this.items.push({
      kind: "user",
      id,
      text: this.#cut(id, sent(text), PREVIEW_CHARS.text),
      from: provenance({ kind: "agent" }, "delegation"),
    });
  }

  /** One answer takes several lines, a block in each. */
  #addAnswer(
    message: NonNullable<Line["message"]>,
    blocks: readonly Block[],
    { id, at }: Place,
  ): void {
    const goesOn =
      this.#last !== undefined && this.#last.id === message.id
        ? this.#last.item
        : undefined;
    const made = blocks.flatMap((block) =>
      this.#shown(block, goesOn?.id ?? id, at),
    );
    const stopReason = STOPS[message.stop_reason ?? ""] ?? "toolUse";
    if (goesOn !== undefined) {
      goesOn.blocks.push(...made);
      goesOn.stopReason = stopReason;
      goesOn.workFinishedAt = at;
      return;
    }
    const item = {
      kind: "assistant" as const,
      id,
      blocks: made,
      stopReason,
      workStartedAt: this.#before === 0 ? at : this.#before,
      workFinishedAt: at,
    };
    this.items.push(item);
    this.#last = { id: message.id ?? "", item };
  }

  /** A block of an answer as it is shown; a call is remembered for its result. */
  #shown(block: Block, entry: number, at: number): AssistantBlock[] {
    const { type, text = "", thinking = "" } = block;
    if (type === "text" && text.trim() !== "")
      return [{ type, text: this.#cut(entry, text, PREVIEW_CHARS.text) }];
    if (type === "thinking" && thinking !== "")
      return [{ type, text: this.#cut(entry, thinking, PREVIEW_CHARS.text) }];
    if (type !== "tool_use" || block.id === undefined) return [];
    const as = shownAs(block.name ?? "", block.input ?? {});
    if (as === undefined) return [];
    this.#calls.set(block.id, { name: as.name, at });
    const args =
      as.about === undefined ? as.args : { ...as.args, description: as.about };
    return [
      {
        type: "toolCall",
        callId: block.id,
        name: as.name,
        arguments: this.#cut(
          entry,
          JSON.stringify(args, null, 2),
          PREVIEW_CHARS.arguments,
        ),
      },
    ];
  }
}
