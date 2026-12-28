// What Claude Code's helpers spent. Its own output tells only what the conversation itself spent; each helper's session
// is saved in a file of its own beside the conversation's, and there every answer says what it cost.
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Usage } from "@workstation/protocol";
import type { Api, Model } from "../../engine/ai.ts";
import { calculateCost } from "../../engine/ai.ts";
import { addUsage, ZERO_USAGE } from "../../engine/mapping.ts";
import { CLAUDE_CODE, claudeModels } from "../models.ts";

/** What one helper's session has spent so far, by `provider/model`. */
export type HelperSpent = {
  path: string;
  size: number;
  models: Record<string, Usage>;
};

type Line = {
  type?: string;
  timestamp?: string;
  message?: {
    id?: string;
    model?: string;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
  };
};

/** The price list's model for what an answer names, which may end in a date. */
function priced(name: string, models: readonly Model<Api>[]) {
  return models.find(({ id }) => name === id || name.startsWith(`${id}-`));
}

async function spentIn(
  path: string,
  since: number,
  models: readonly Model<Api>[],
): Promise<Record<string, Usage>> {
  // An answer takes several lines, each with the same id and, once it has ended, the same numbers.
  const answers = new Map<string, NonNullable<Line["message"]>>();
  const lines = createInterface({ input: createReadStream(path) });
  for await (const row of lines) {
    if (!row.includes('"usage"')) continue;
    let line: Line;
    try {
      line = JSON.parse(row) as Line;
    } catch {
      // The last line may be cut off.
      continue;
    }
    const { message } = line;
    if (line.type !== "assistant" || message?.id === undefined) continue;
    if (Date.parse(line.timestamp ?? "") >= since)
      answers.set(message.id, message);
  }
  const out: Record<string, Usage> = {};
  for (const { model: name = "", usage } of answers.values()) {
    const input = usage?.input_tokens ?? 0;
    const output = usage?.output_tokens ?? 0;
    const cacheRead = usage?.cache_read_input_tokens ?? 0;
    const cacheWrite = usage?.cache_creation_input_tokens ?? 0;
    const totalTokens = input + output + cacheRead + cacheWrite;
    if (totalTokens === 0) continue;
    const model = priced(name, models);
    const spent = {
      ...{ input, output, cacheRead, cacheWrite, totalTokens },
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    };
    if (model !== undefined) spent.cost = calculateCost(model, spent);
    const key = `${CLAUDE_CODE}/${model?.id ?? name}`;
    out[key] = addUsage(out[key] ?? ZERO_USAGE, spent);
  }
  return out;
}

/**
 * What the helpers of a saved session have spent from `since` on, one entry for each file that has grown since `sizeOf`
 * last knew it.
 */
export async function helpersSpent(
  transcript: string,
  since: number,
  sizeOf: (path: string) => number | undefined,
): Promise<HelperSpent[]> {
  const folder = join(transcript.replace(/\.jsonl$/, ""), "subagents");
  const names = await readdir(folder, { recursive: true }).catch(() => []);
  const models = claudeModels();
  const found: HelperSpent[] = [];
  for (const name of names) {
    if (!name.endsWith(".jsonl")) continue;
    const path = join(folder, name);
    const about = await stat(path).catch(() => undefined);
    if (about?.isFile() !== true || about.mtimeMs < since) continue;
    const { size } = about;
    if (size === sizeOf(path)) continue;
    found.push({ path, size, models: await spentIn(path, since, models) });
  }
  return found;
}
