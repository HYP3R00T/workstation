// What one of Claude Code's helpers did, for the owner to read while it works and afterwards. Claude Code writes each
// helper's session to a file of its own beside the conversation's, step by step; this reads it as a transcript.
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  type AssistantBlock,
  type HelperPage,
  type Item,
  provenance,
} from "@workstation/protocol";
import { clip, PREVIEW_CHARS } from "../../engine/mapping.ts";
import { AGENT_ID, shownAs } from "../session/names.ts";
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

/** A helper's saved session as items; an item's number comes from its line in the file, so it stays. `whole`: those not to cut short. */
export function helperItems(
  saved: string,
  mask: (text: string) => string,
  whole: ReadonlySet<number> = new Set(),
): Item[] {
  const items: Item[] = [];
  const calls = new Map<string, { name: string; at: number }>();
  let last: { id: string; item: Extract<Item, { kind: "assistant" }> } | null =
    null;
  /** When what came before was done, so that an answer's time counts from there. */
  let before = 0;
  const cut = (id: number, text: string, most: number) =>
    clip(mask(text), whole.has(id) ? undefined : most);
  for (const [index, row] of saved.split("\n").entries()) {
    if (!/"type":"(user|assistant)"/.test(row)) continue;
    let line: Line;
    try {
      line = JSON.parse(row) as Line;
    } catch {
      // The last line may be half written.
      continue;
    }
    const { message } = line;
    if (message === undefined || line.isCompactSummary === true) continue;
    // A line can hold several results, each an item of its own.
    const id = index * 100 + 1;
    const at = Date.parse(line.timestamp ?? "") || before;
    const { content } = message;
    const blocks = Array.isArray(content) ? (content as Block[]) : [];
    if (line.type === "user") {
      last = null;
      const results = blocks.filter(({ type }) => type === "tool_result");
      for (const [nth, block] of results.entries()) {
        const callId = block.tool_use_id ?? "";
        const call = calls.get(callId);
        if (call === undefined) continue;
        items.push({
          kind: "toolResult",
          id: id + nth,
          callId,
          name: call.name,
          isError: block.is_error === true,
          output: cut(id + nth, textIn(block.content), PREVIEW_CHARS.output),
          durationMs: Math.max(0, at - call.at),
        });
      }
      const text = textIn(content);
      const isFirst = items.length === 0;
      const said = line.origin?.kind === "coordinator";
      // Everything else is what Claude Code tells it for itself.
      if (results.length === 0 && text !== "" && (isFirst || said))
        items.push({
          kind: "user",
          id,
          text: cut(id, sent(text), PREVIEW_CHARS.text),
          from: provenance({ kind: "agent" }, "delegation"),
        });
      before = at;
      continue;
    }
    if (line.type !== "assistant") continue;
    // One answer takes several lines, a block in each.
    const goesOn = last !== null && last.id === message.id ? last.item : null;
    const entry = goesOn?.id ?? id;
    const made: AssistantBlock[] = [];
    for (const block of blocks) {
      if (block.type === "text" && (block.text ?? "").trim() !== "")
        made.push({
          type: "text",
          text: cut(entry, block.text ?? "", PREVIEW_CHARS.text),
        });
      else if (block.type === "thinking" && (block.thinking ?? "") !== "")
        made.push({
          type: "thinking",
          text: cut(entry, block.thinking ?? "", PREVIEW_CHARS.text),
        });
      else if (block.type === "tool_use" && block.id !== undefined) {
        const as = shownAs(block.name ?? "", block.input ?? {});
        if (as === undefined) continue;
        calls.set(block.id, { name: as.name, at });
        const args =
          as.about === undefined
            ? as.args
            : { ...as.args, description: as.about };
        made.push({
          type: "toolCall",
          callId: block.id,
          name: as.name,
          arguments: cut(
            entry,
            JSON.stringify(args, null, 2),
            PREVIEW_CHARS.arguments,
          ),
        });
      }
    }
    const stopReason = STOPS[message.stop_reason ?? ""] ?? "toolUse";
    if (goesOn !== null) {
      goesOn.blocks.push(...made);
      goesOn.stopReason = stopReason;
      goesOn.workFinishedAt = at;
    } else {
      const item = {
        kind: "assistant" as const,
        id,
        blocks: made,
        stopReason,
        workStartedAt: before === 0 ? at : before,
        workFinishedAt: at,
      };
      items.push(item);
      last = { id: message.id ?? "", item };
    }
    before = at;
  }
  return items.filter(
    (item) => item.kind !== "assistant" || item.blocks.length > 0,
  );
}

type Found = { path: string; agent: string; title: string };

type About = { toolUseId?: string; description?: string };

const aboutIn = async (path: string): Promise<About> =>
  JSON.parse(
    await readFile(path.replace(/\.jsonl$/, ".meta.json"), "utf8").catch(
      () => "{}",
    ),
  ) as About;

/** The file of the helper `id` names: its own id, or the step that started it. */
async function findIn(folder: string, id: string): Promise<Found | undefined> {
  const names = await readdir(folder, { recursive: true }).catch(() => []);
  for (const name of names) {
    const agent = /^agent-(.+)\.jsonl$/.exec(basename(name))?.[1];
    if (agent === undefined) continue;
    const path = join(folder, name);
    if (AGENT_ID.test(id) && agent !== id) continue;
    const about = await aboutIn(path).catch((): About => ({}));
    if (agent !== id && about.toolUseId !== id) continue;
    return { path, agent, title: about.description ?? "Helper" };
  }
  return undefined;
}

export class HelperViews {
  /** Where each was found: a helper's file stays where it is. */
  readonly #found = new Map<string, Found>();

  async #find(transcript: string, id: string): Promise<Found | undefined> {
    const known = this.#found.get(id);
    if (known !== undefined) return known;
    // A conversation that began again has its older helpers beside its older session.
    const all = dirname(transcript);
    const own = basename(transcript, ".jsonl");
    const others = await readdir(all, { withFileTypes: true }).catch(() => []);
    const sessions = [
      own,
      ...others.flatMap((entry) =>
        entry.isDirectory() && entry.name !== own ? [entry.name] : [],
      ),
    ];
    for (const session of sessions) {
      const found = await findIn(join(all, session, "subagents"), id);
      if (found === undefined) continue;
      this.#found.set(id, found);
      return found;
    }
    return undefined;
  }

  /** What it did so far; undefined when Claude Code kept nothing of it. `runs`: whether an agent works now. */
  async page(
    transcript: string,
    id: string,
    whole: ReadonlySet<number>,
    runs: (agent: string) => boolean,
    mask: (text: string) => string,
  ): Promise<HelperPage | undefined> {
    const found = await this.#find(transcript, id);
    if (found === undefined) return undefined;
    // Asked first: one that ends meanwhile is read once more.
    const running = runs(found.agent);
    const saved = await readFile(found.path, "utf8").catch(() => undefined);
    if (saved === undefined) return undefined;
    const began = await stat(found.path).then(({ birthtimeMs }) => birthtimeMs);
    const items = helperItems(saved, mask, whole);
    const first = items.find((item) => item.kind === "assistant");
    return {
      id: found.agent,
      title: mask(found.title),
      running,
      since: first?.workStartedAt ?? Math.round(began),
      items,
    };
  }
}
