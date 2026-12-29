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
import { parseArgs } from "node:util";
import type { Live, ServerEvent, Workspace } from "@workstation/protocol";
import { type CoreClient, connect } from "../install/lifecycle/client.ts";
import { Answers } from "./chat/answers.ts";
import { Cards } from "./chat/cards.ts";
import { note, quietly } from "./chat/screen.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { conversation: { type: "string", short: "c" } },
});
const once = positionals.join(" ").trim();

/** Follows a conversation: prints its answers and questions, and knows when the answer to one message is there. */
class Following {
  readonly cards: Cards;
  /** Resolved when the one message that was sent has its answer. */
  readonly done: Promise<void>;
  readonly #answers = new Answers();
  /** Waits no longer for that answer. */
  readonly leave: () => void;
  // Sending one message ends with its answer: the run is over and its last entry is not a tool call.
  #started = once === "";
  #finalSeen = false;
  #busy = false;
  #waiting = 0;

  constructor(client: CoreClient, id: number) {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.done = promise;
    this.leave = resolve;
    this.cards = new Cards(client, id, once === "" ? undefined : resolve);
  }

  take(event: ServerEvent): void {
    if (event.type === "snapshot") {
      // Sending one message answers only what it raises: questions already waiting stay in the Inbox.
      if (once !== "") this.cards.leaveEarlier(event.live);
      this.#live(event.live);
    } else if (event.type === "live") this.#live(event.live);
    else if (event.type === "text") this.#answers.text(event.text);
    else if (event.type === "items" && this.#started)
      for (const item of event.items) {
        if (item.kind !== "assistant") continue;
        if (item.stopReason !== "toolUse") this.#finalSeen = true;
        this.#answers.whole(item);
        this.#settle();
      }
  }

  #live(live: Live): void {
    this.#answers.tools(live);
    this.#waiting = this.cards.update(live);
    if (live.busy) this.#started = true;
    this.#busy = live.busy;
    this.#settle();
  }

  #settle(): void {
    if (
      once !== "" &&
      this.#started &&
      this.#finalSeen &&
      !this.#busy &&
      this.#waiting === 0
    )
      this.leave();
  }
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
  const lines = createInterface({
    input: stdin,
    output: stdout,
    terminal: stdout.isTTY,
  });
  const stop = new AbortController();
  const following = new Following(client, id);
  const { cards } = following;
  const stream = client.events(
    id,
    (event) => following.take(event),
    stop.signal,
  );
  const send = (text: string) =>
    client.request<{ error?: string } | undefined>(
      "POST",
      `/api/conversations/${id}/messages`,
      { clientId: randomUUID(), text },
    );

  if (once !== "") {
    const sent = await send(once);
    if (sent.status >= 400) throw new Error(JSON.stringify(sent.body));
    lines.on("line", (line) => quietly(cards.answer(line.trim())));
    lines.on("close", () => {
      // Ctrl-D, or a pipe that ended: a card waits in the app.
      if (cards.open > 0) following.leave();
    });
    await following.done;
  } else {
    note(`${title} · ${client.url} · /quit to leave`);
    for (;;) {
      const line = await lines.question("› ").catch(() => "/quit");
      if (line.trim() === "/quit") break;
      if ((await cards.answer(line.trim())) || line.trim() === "") continue;
      const sent = await send(line);
      if (sent.status >= 400) note(`! ${sent.body?.error ?? sent.status}`);
    }
  }
  stop.abort();
  cards.stop();
  lines.close();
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
