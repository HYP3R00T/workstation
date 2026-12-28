// Workstation in a terminal, a client of Core like the page. It signs in to the running Core (install/lifecycle/client.ts),
// opens Athena's conversation (or the one given), streams her answers, sends what is typed, and puts her questions as
// prompts.
//
//   workstation chat                    talk with Athena; /quit or Ctrl-D leaves
//   workstation chat "where are we?"    send one message, print the answer, and leave
//   workstation chat --conversation 12  another conversation
//
// A card can be answered here once the owner allows this terminal in the app: it signs in with the owner token, which any
// program of theirs could.
import { randomUUID } from "node:crypto";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import type {
  AskQuestion,
  Item,
  Live,
  ServerEvent,
  Session,
  Workspace,
} from "@workstation/protocol";
import { messageOf } from "../base/shared/errors.ts";
import { type CoreClient, connect } from "../install/lifecycle/client.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { conversation: { type: "string", short: "c" } },
});
const once = positionals.join(" ").trim();
const dim = (text: string) => (stdout.isTTY ? `\x1b[2m${text}\x1b[0m` : text);
const bold = (text: string) => (stdout.isTTY ? `\x1b[1m${text}\x1b[0m` : text);

type Card = { callId: string; question: AskQuestion };

/** A card as the terminal shows it, with how to answer it. */
function show({ question }: Card): void {
  stdout.write(`\n${bold(`? ${question.title}`)}\n`);
  if (question.message) stdout.write(`${dim(question.message)}\n`);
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

async function main(client: CoreClient): Promise<void> {
  const workspace = (await client.request<Workspace>("GET", "/api/workspace"))
    .body;
  const id =
    values.conversation === undefined
      ? workspace.coordinator
      : Number(values.conversation);
  const title =
    workspace.conversations.find((item) => item.id === id)?.title ?? `#${id}`;
  const rl = createInterface({
    input: stdin,
    output: stdout,
    terminal: stdout.isTTY,
  });
  const stop = new AbortController();
  // What is printed of the answer being written, so each `text` event adds only what is new.
  let generation = "";
  let printed = 0;
  let streamed = false;
  let busy = false;
  let started = once === "";
  const shownTools = new Set<string>();
  const earlier = new Set<string>();
  const seen = new Set<string>();
  /** The cards on screen that wait for an answer: the next line typed is for the first. */
  const cards: Card[] = [];
  // This sign-in gives no yes until the owner allows it in the app (safety/auth/auth.ts); it asks when the first card comes.
  let allowed = false;
  let asked = false;
  let finished: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finished = resolve;
  });

  const mayAnswer = async () => {
    allowed ||=
      (await client.request<Session>("GET", "/api/session")).body.waits !==
      true;
    return allowed;
  };
  /** Says how to answer the first card, and once the owner allowed it, that it can be answered here. */
  const offer = async (): Promise<void> => {
    const hint = () => {
      const [card] = cards;
      if (card !== undefined)
        stdout.write(
          `${dim(`(${HINTS[card.question.kind]}; empty answers later)`)}\n› `,
        );
    };
    if (await mayAnswer()) return hint();
    if (asked) return;
    asked = true;
    await client.request("POST", "/api/session/ask");
    stdout.write(
      `${dim("Answer it in Workstation. Or allow this terminal there, under New sign-in at its foot, and answer here.")}\n`,
    );
    while (!stop.signal.aborted && !(await mayAnswer())) await delay(1_000);
    if (!stop.signal.aborted) hint();
  };
  /** What went wrong beside the talk is said, and the chat goes on. */
  const quietly = (work: Promise<unknown>): void =>
    void work.catch((error: unknown) =>
      stdout.write(`${dim(`! ${messageOf(error)}`)}\n`),
    );
  /** Takes a line for the first card; false when it is for the chat. */
  const forCard = async (line: string): Promise<boolean> => {
    const [card] = cards;
    if (card === undefined) return false;
    if (line === "") {
      cards.shift();
      stdout.write(`${dim("Left for later: it waits in the Inbox.")}\n`);
      // Sending one message waits for its answer, not for a question left for later.
      if (once !== "") finished();
      else quietly(offer());
      return true;
    }
    const value = answerOf(card.question, line);
    if (value === undefined || !(await mayAnswer())) {
      stdout.write(
        `${dim(value === undefined ? `Type ${HINTS[card.question.kind]}, or nothing to answer later.` : "Allow this terminal in Workstation first, or answer there. Nothing leaves it for later.")}\n`,
      );
      return true;
    }
    const sent = await client.request<{ error?: string }>(
      "POST",
      `/api/conversations/${id}/answer`,
      { callId: card.callId, answer: { outcome: "answered", value } },
    );
    if (sent.status >= 400)
      stdout.write(`${dim(`! ${sent.body.error ?? sent.status}`)}\n`);
    else cards.splice(cards.indexOf(card), 1);
    if (cards.length > 0) quietly(offer());
    return true;
  };

  const onLive = (live: Live) => {
    for (const tool of live.tools)
      if (!shownTools.has(tool.callId) && tool.status === "running") {
        shownTools.add(tool.callId);
        stdout.write(`\n${dim(`▸ ${tool.name}`)}\n`);
      }
    const waiting = (live.asks ?? []).filter(
      (item) => !earlier.has(item.callId) && item.saved !== true,
    );
    for (const card of [...cards])
      if (!waiting.some((item) => item.callId === card.callId)) {
        cards.splice(cards.indexOf(card), 1);
        stdout.write(`${dim("Settled.")}\n`);
      }
    for (const card of waiting)
      if (!seen.has(card.callId)) {
        seen.add(card.callId);
        show(card);
        // Nobody can type here, or what it asks for has no place in a terminal.
        if (!stdin.isTTY || HINTS[card.question.kind] === undefined) {
          stdout.write(`${dim("Answer it in Workstation.")}\n`);
          if (once !== "") finished();
          continue;
        }
        cards.push(card);
        quietly(offer());
      }
    if (live.busy) started = true;
    busy = live.busy;
    pending = waiting.length;
    settle();
  };
  // Sending one message ends with its answer: the run is over and its last entry is not a tool call.
  let finalSeen = false;
  let pending = 0;
  const settle = () => {
    if (once !== "" && started && finalSeen && !busy && pending === 0)
      finished();
  };
  const onItem = (item: Item) => {
    if (item.kind !== "assistant") return;
    if (item.stopReason !== "toolUse") finalSeen = true;
    const text = item.blocks
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join("\n")
      .trim();
    // What streamed is already on screen: only the rest of the answer is printed.
    const rest = streamed ? text.slice(printed) : text;
    if (rest !== "") stdout.write(rest);
    if (streamed || rest !== "") stdout.write("\n");
    streamed = false;
    settle();
  };
  const onEvent = (event: ServerEvent) => {
    if (event.type === "snapshot") {
      // Sending one message answers only what it raises: questions already waiting stay in the Inbox.
      if (once !== "")
        for (const item of event.live.asks ?? []) earlier.add(item.callId);
      onLive(event.live);
      return;
    }
    if (event.type === "live") onLive(event.live);
    if (event.type === "items" && started)
      for (const item of event.items) onItem(item);
    if (event.type === "text") {
      const { text } = event;
      if (text.generation !== generation) {
        generation = text.generation;
        printed = 0;
      }
      const end = text.offset + text.text.length;
      if (end > printed) {
        stdout.write(text.text.slice(Math.max(0, printed - text.offset)));
        printed = end;
        streamed = true;
      }
    }
  };
  const stream = client.events(id, onEvent, stop.signal);
  const send = (text: string) =>
    client.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });

  if (once !== "") {
    const sent = await send(once);
    if (sent.status >= 400) throw new Error(JSON.stringify(sent.body));
    rl.on("line", (line) => quietly(forCard(line.trim())));
    rl.on("close", () => {
      // Ctrl-D, or a pipe that ended: a card waits in the app.
      if (cards.length > 0) finished();
    });
    await done;
  } else {
    stdout.write(`${dim(`${title} · ${client.url} · /quit to leave`)}\n`);
    for (;;) {
      const line = await rl.question("› ").catch(() => "/quit");
      if (line.trim() === "/quit") break;
      if ((await forCard(line.trim())) || line.trim() === "") continue;
      const sent = await send(line);
      if (sent.status >= 400)
        stdout.write(
          `${dim(`! ${(sent.body as { error?: string })?.error ?? sent.status}`)}\n`,
        );
    }
  }
  stop.abort();
  rl.close();
  await stream.catch(() => undefined);
}

let client: CoreClient | undefined;
try {
  client = await connect();
  await main(client);
} catch (error) {
  console.error(
    `ws: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await client?.close();
}
