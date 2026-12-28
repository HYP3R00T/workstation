// Athena's questions as prompts in the terminal. The next line typed answers the first card on screen, once the owner allowed
// this terminal in the app: it signs in with the owner token, which any program of theirs could.
import { stdin, stdout } from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import type { AskQuestion, Live, Session } from "@workstation/protocol";
import type { CoreClient } from "../../install/lifecycle/client.ts";
import { bold, dim, note, quietly } from "./screen.ts";

type Card = { callId: string; question: AskQuestion };

/** A card as the terminal shows it, with how to answer it. */
function show({ question }: Card): void {
  stdout.write(`\n${bold(`? ${question.title}`)}\n`);
  if (question.message) note(question.message);
  for (const [index, option] of (question.options ?? []).entries())
    stdout.write(
      `  ${index + 1}. ${option.label}${option.reason ? dim(` (${option.reason})`) : ""}\n`,
    );
}

const HINTS: Partial<Record<AskQuestion["kind"], string>> = {
  confirm: "y or n",
  single: "number",
  multi: "numbers, comma-separated",
  text: "your answer",
};

/** What was typed as an answer to the question, or undefined when it is none. */
function answerOf(
  question: AskQuestion,
  line: string,
): string | string[] | boolean | undefined {
  if (question.kind === "confirm")
    return /^y(es)?$/i.test(line)
      ? true
      : /^no?$/i.test(line)
        ? false
        : undefined;
  if (question.kind === "text") return line;
  const options = question.options ?? [];
  const picked = line
    .split(",")
    .map((part) => options[Number(part.trim()) - 1]?.id)
    .filter((id): id is string => id !== undefined);
  // A choice not in the list is the owner's own answer, where the question allows one.
  const own = question.allowOther === true ? [line] : [];
  if (question.kind === "single") return picked[0] ?? own[0];
  return picked.length > 0 ? picked : own.length > 0 ? own : undefined;
}

export class Cards {
  /** The cards on screen that wait for an answer. */
  readonly #cards: Card[] = [];
  /** Those that waited before the chat began: they stay in the Inbox. */
  readonly #earlier = new Set<string>();
  readonly #seen = new Set<string>();
  readonly #client: CoreClient;
  readonly #id: number;
  /** Set when one message is sent and its answer awaited: called when a card is left to be answered elsewhere. */
  readonly #leave: (() => void) | undefined;
  // This sign-in gives no yes until the owner allows it in the app (safety/auth/auth.ts); it asks when the first card comes.
  #allowed = false;
  #asked = false;
  #stopped = false;

  constructor(client: CoreClient, id: number, leave: (() => void) | undefined) {
    this.#client = client;
    this.#id = id;
    this.#leave = leave;
  }

  get open(): number {
    return this.#cards.length;
  }

  stop(): void {
    this.#stopped = true;
  }

  leaveEarlier(live: Live): void {
    for (const item of live.asks ?? []) this.#earlier.add(item.callId);
  }

  /** Takes away the cards that are settled and shows those that came. Says how many wait. */
  update(live: Live): number {
    const waiting = (live.asks ?? []).filter(
      (item) => !this.#earlier.has(item.callId) && item.saved !== true,
    );
    for (const card of [...this.#cards])
      if (!waiting.some((item) => item.callId === card.callId)) {
        this.#take(card);
        note("Settled.");
      }
    for (const card of waiting)
      if (!this.#seen.has(card.callId)) {
        this.#seen.add(card.callId);
        show(card);
        // Nobody can type here, or what it asks for has no place in a terminal.
        if (!stdin.isTTY || HINTS[card.question.kind] === undefined) {
          note("Answer it in Workstation.");
          this.#leave?.();
          continue;
        }
        this.#cards.push(card);
        quietly(this.#offer());
      }
    return waiting.length;
  }

  /** Takes a line for the first card; false when it is for the chat. */
  async answer(line: string): Promise<boolean> {
    const [card] = this.#cards;
    if (card === undefined) return false;
    if (line === "") {
      this.#cards.shift();
      note("Left for later: it waits in the Inbox.");
      // Sending one message waits for its answer, not for a question left for later.
      if (this.#leave !== undefined) this.#leave();
      else quietly(this.#offer());
      return true;
    }
    const value = answerOf(card.question, line);
    if (value === undefined || !(await this.#mayAnswer())) {
      note(
        value === undefined
          ? `Type ${HINTS[card.question.kind]}, or nothing to answer later.`
          : "Allow this terminal in Workstation first, or answer there. Nothing leaves it for later.",
      );
      return true;
    }
    const sent = await this.#client.request<{ error?: string }>(
      "POST",
      `/api/conversations/${this.#id}/answer`,
      { callId: card.callId, answer: { outcome: "answered", value } },
    );
    if (sent.status >= 400) note(`! ${sent.body.error ?? sent.status}`);
    else this.#take(card);
    if (this.#cards.length > 0) quietly(this.#offer());
    return true;
  }

  #take(card: Card): void {
    const at = this.#cards.indexOf(card);
    if (at !== -1) this.#cards.splice(at, 1);
  }

  async #mayAnswer(): Promise<boolean> {
    this.#allowed ||=
      (await this.#client.request<Session>("GET", "/api/session")).body
        .waits !== true;
    return this.#allowed;
  }

  /** Says how to answer the first card, and once the owner allowed it, that it can be answered here. */
  async #offer(): Promise<void> {
    if (await this.#mayAnswer()) return this.#hint();
    if (this.#asked) return;
    this.#asked = true;
    await this.#client.request("POST", "/api/session/ask");
    note(
      "Answer it in Workstation. Or allow this terminal there, under New sign-in at its foot, and answer here.",
    );
    while (!this.#stopped && !(await this.#mayAnswer())) await delay(1_000);
    if (!this.#stopped) this.#hint();
  }

  #hint(): void {
    const [card] = this.#cards;
    if (card !== undefined)
      stdout.write(
        `${dim(`(${HINTS[card.question.kind]}; empty answers later)`)}\n› `,
      );
  }
}
