// The routing model: before a coordinator starts on the owner's message, a small decision model (a pi classifier, such
// as ChatGPT's gpt-6-luna or a free one on OpenRouter) reads it with the coordinator's agents and picks where it goes:
// handle it here, hand it to one agent, or ask the owner first. Its pick reaches the coordinator as a system note after
// the message, a suggestion it may overrule. Off, unknown or failing, nothing is added and the coordinator decides
// alone, as before. Every decision is kept, newest last, so Usage can show what was picked and how sure it was.
import { appendFile, readFile } from "node:fs/promises";
import { provenance, type RoutingDecision } from "@workstation/protocol";
import type {
  ClassifierChoiceQuestion,
  ClassifierResult,
} from "../engine/ai.ts";
import { envelope } from "../provenance/envelope.ts";
import { writePrivateFile } from "../storage/home.ts";

/** The choices besides the agents. */
export const HERE = "here";
export const ASK = "ask";
const AGENT = "agent:";

/** At most this many agents are offered, so the question stays small. */
const MAX_AGENTS = 24;

export type RoutingAgent = { name: string; description: string };

/** The one question the classifier answers: a choice among here, ask and each agent, judged by its description. */
export function routingQuestion(
  agents: readonly RoutingAgent[],
): ClassifierChoiceQuestion {
  const criteria: Record<string, string> = {
    [HERE]:
      "The coordinator can answer or do this itself: a question, a quick look, a small change, or planning.",
    [ASK]:
      "The message is unclear, or it needs a decision from the owner before anyone starts.",
  };
  for (const agent of agents.slice(0, MAX_AGENTS))
    criteria[`${AGENT}${agent.name}`] =
      agent.description.trim().slice(0, 400) || agent.name;
  return {
    type: "choice",
    instructions:
      "Pick who should take the owner's message: the coordinator itself, one of the listed agents (each described by what it does), or nobody until the owner is asked.",
    criteria,
  };
}

/** The decision from a classifier's answer, or undefined when it failed or answered something else. */
export function decisionFrom(
  result: ClassifierResult,
  conversationId: number,
  at: number,
): RoutingDecision | undefined {
  if (result.stopReason !== "stop") return undefined;
  const answer = result.answers.route;
  if (answer?.type !== "choice") return undefined;
  return {
    at,
    conversationId,
    model: `${result.provider}/${result.model}`,
    choice: answer.choice,
    confidence: answer.confidence,
    probabilities: answer.probabilities,
    ...(result.usage === undefined
      ? {}
      : { tokens: result.usage.totalTokens, cost: result.usage.cost.total }),
  };
}

/** A choice in words, for the note and for Usage. */
export function choiceName(choice: string): string {
  if (choice === HERE) return "handle it here";
  if (choice === ASK) return "ask the owner first";
  if (choice.startsWith(AGENT))
    return `hand it to ${choice.slice(AGENT.length)}`;
  return choice;
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** The note the coordinator gets after the owner's message: a system envelope with the pick and the runners-up. */
export function routingNote(decision: RoutingDecision): string {
  const others = Object.entries(decision.probabilities)
    .filter(([choice]) => choice !== decision.choice)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([choice, p]) => `${choiceName(choice)} ${percent(p)}`);
  const body = [
    `The routing model suggests you ${choiceName(decision.choice)} (${percent(decision.confidence)} sure).`,
    others.length === 0 ? "" : `Next: ${others.join(", ")}.`,
    "It is only a suggestion from a small model: decide yourself.",
  ]
    .filter((line) => line !== "")
    .join(" ");
  return envelope(
    provenance({ kind: "system", name: "routing" }, "notice"),
    body,
  );
}

/** The kept decisions: one JSON line each, owner-only, the newest last; the oldest go past `keep`. */
export class RoutingLog {
  readonly #path: string;
  readonly #keep: number;
  #count: number | undefined;

  constructor(path: string, keep = 5000) {
    this.#path = path;
    this.#keep = keep;
  }

  async add(decision: RoutingDecision): Promise<void> {
    await appendFile(this.#path, `${JSON.stringify(decision)}\n`, {
      mode: 0o600,
    });
    this.#count = (this.#count ?? (await this.list()).length) + 1;
    if (this.#count > this.#keep * 1.2) {
      const kept = (await this.list()).slice(-this.#keep);
      await writePrivateFile(
        this.#path,
        `${kept.map((item) => JSON.stringify(item)).join("\n")}\n`,
      );
      this.#count = kept.length;
    }
  }

  /** Every kept decision, oldest first; a line that does not parse is skipped. */
  async list(): Promise<RoutingDecision[]> {
    const text = await readFile(this.#path, "utf8").catch(() => "");
    const out: RoutingDecision[] = [];
    for (const line of text.split("\n")) {
      if (line.trim() === "") continue;
      try {
        out.push(JSON.parse(line) as RoutingDecision);
      } catch {
        // A torn last line from a crash: skip it.
      }
    }
    return out;
  }
}
