// Workstation in a terminal, a client of Core like the page. It signs in to the running Core (lifecycle/client.ts),
// opens Athena's conversation (or the one given), streams her answers, sends what is typed, and puts her questions as
// prompts.
//
//   workstation chat                    talk with Athena; /quit or Ctrl-D leaves
//   workstation chat "where are we?"    send one message, print the answer, and leave
//   workstation chat --conversation 12  another conversation
import { randomUUID } from "node:crypto";
import { stdin, stdout } from "node:process";
import { createInterface, type Interface } from "node:readline/promises";
import { parseArgs } from "node:util";
import type {
  AskQuestion,
  Item,
  Live,
  ServerEvent,
  Workspace,
} from "@workstation/protocol";
import { type CoreClient, connect } from "../lifecycle/client.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { conversation: { type: "string", short: "c" } },
});
const once = positionals.join(" ").trim();
const dim = (text: string) => (stdout.isTTY ? `\x1b[2m${text}\x1b[0m` : text);
const bold = (text: string) => (stdout.isTTY ? `\x1b[1m${text}\x1b[0m` : text);

/** The answer to one question, read from the terminal; undefined leaves it for later (the app shows it too). */
async function ask(
  rl: Interface,
  question: AskQuestion,
): Promise<string | string[] | boolean | undefined> {
  stdout.write(`\n${bold(`? ${question.title}`)}\n`);
  if (question.message) stdout.write(`${dim(question.message)}\n`);
  if (question.kind === "form") {
    stdout.write(`${dim("A form: fill it in in the app.")}\n`);
    return undefined;
  }
  const options = question.options ?? [];
  for (const [index, option] of options.entries())
    stdout.write(
      `  ${index + 1}. ${option.label}${option.reason ? dim(` (${option.reason})`) : ""}\n`,
    );

  const hint =
    question.kind === "confirm"
      ? "y/n"
      : question.kind === "single"
        ? "number"
        : question.kind === "multi"
          ? "numbers, comma-separated"
          : "your answer";
  // Input that ended (a pipe, Ctrl-D) leaves the question for later.
  const line = (
    await rl
      .question(`${dim(`(${hint}; empty answers later) `)}> `)
      .catch(() => "")
  ).trim();
  if (line === "") return undefined;
  if (question.kind === "confirm") return /^y(es)?$/i.test(line);
  if (question.kind === "text") return line;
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
  const answered = new Set<string>();
  const earlier = new Set<string>();
  let asking = Promise.resolve();
  let finished: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finished = resolve;
  });

  const onLive = (live: Live) => {
    for (const tool of live.tools)
      if (!shownTools.has(tool.callId) && tool.status === "running") {
        shownTools.add(tool.callId);
        stdout.write(`\n${dim(`▸ ${tool.name}`)}\n`);
      }
    for (const item of live.asks ?? []) {
      if (
        answered.has(item.callId) ||
        earlier.has(item.callId) ||
        item.saved === true
      )
        continue;
      answered.add(item.callId);
      asking = asking.then(async () => {
        const value = await ask(rl, item.question);
        if (value === undefined) {
          stdout.write(`${dim("Left for later: it waits in the Inbox.")}\n`);
          // Sending one message waits for its answer, not for a question left for later.
          if (once !== "") finished();
          return;
        }
        const sent = await client.request<{ error?: string }>(
          "POST",
          `/api/conversations/${id}/answer`,
          { callId: item.callId, answer: { outcome: "answered", value } },
        );
        if (sent.status >= 400)
          stdout.write(`${dim(`! ${sent.body.error ?? sent.status}`)}\n`);
      });
    }
    if (live.busy) started = true;
    busy = live.busy;
    pending = (live.asks ?? []).filter(
      (item) => !earlier.has(item.callId),
    ).length;
    settle();
  };
  // Sending one message ends with its answer: the run is over and its last entry is not a tool call.
  let finalSeen = false;
  let pending = 0;
  const settle = () => {
    if (once !== "" && started && finalSeen && !busy && pending === 0)
      void asking.then(() => finished());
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
    await done;
  } else {
    stdout.write(`${dim(`${title} · ${client.url} · /quit to leave`)}\n`);
    for (;;) {
      await asking;
      const line = await rl.question("› ").catch(() => "/quit");
      if (line.trim() === "/quit") break;
      if (line.trim() === "") continue;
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
