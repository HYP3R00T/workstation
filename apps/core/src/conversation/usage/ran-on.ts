// Which account each part of an answer ran on. Pi has every account as a provider of its own, so the model's provider
// says it. Claude Code's accounts share one provider: each of its answers in the conversation names its own
// (models/claude-code/session/answer.ts).
import { claudeAccountKey, type Usage } from "@workstation/protocol";
import { CLAUDE_CODE } from "../../models/claude-code/models.ts";
import type { EntryRecord } from "../../models/engine/durable.ts";

/** Tokens by model and by account; "" for what nobody can say the account of. */
export type RanOn = Record<string, Record<string, number>>;

/** What Claude Code's own answers say: tokens by account and model. Those of before `since`, or up to `seen`, are of an earlier answer. */
function saidBy(
  entries: readonly EntryRecord[],
  since: number,
  seen: number,
): Map<string, Map<string, number>> {
  const said = new Map<string, Map<string, number>>();
  for (const entry of entries)
    for (const message of entry.model ?? []) {
      if (message.role !== "assistant" || message.provider !== CLAUDE_CODE)
        continue;
      if (message.timestamp < since || Number(entry.id) <= seen) continue;
      const { account } = message as { account?: unknown };
      const key = typeof account === "string" ? claudeAccountKey(account) : "";
      const models = said.get(key) ?? new Map<string, number>();
      said.set(key, models);
      const model = `${CLAUDE_CODE}/${message.model}`;
      models.set(model, (models.get(model) ?? 0) + message.usage.totalTokens);
    }
  return said;
}

/**
 * The accounts an answer's tokens were spent on. Where several answered in turn, as after one came to its limit, each has
 * what its own answers say, and what is left, such as its helpers' part, is nobody's rather than a guess.
 */
export function ranOn(
  models: Readonly<Record<string, Usage>>,
  entries: readonly EntryRecord[],
  since: number,
  seen = 0,
): RanOn {
  const said = saidBy(entries, since, seen);
  const [only] = said.keys();
  const found: RanOn = {};
  for (const [model, { totalTokens }] of Object.entries(models)) {
    const provider = model.split("/", 1)[0] ?? "";
    if (provider !== CLAUDE_CODE) {
      found[model] = { [provider]: totalTokens };
      continue;
    }
    if (said.size < 2) {
      found[model] = { [only ?? ""]: totalTokens };
      continue;
    }
    const parts: Record<string, number> = {};
    let left = totalTokens;
    for (const [account, spent] of said) {
      const part = Math.min(left, spent.get(model) ?? 0);
      if (account === "" || part <= 0) continue;
      parts[account] = part;
      left -= part;
    }
    if (left > 0) parts[""] = left;
    found[model] = parts;
  }
  return found;
}
