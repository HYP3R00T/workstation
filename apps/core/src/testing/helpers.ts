// Helpers for Core's tests, as a client sees Core: signing in, reading the SSE stream, sending, and waiting.
import { readFile } from "node:fs/promises";
import type {
  Item,
  Page,
  SendResult,
  ServerEvent,
  Workspace,
} from "@workstation/protocol";
import { instructionsFor } from "../conversation/instructions/instruction-layers.ts";
import {
  DEFAULT_PROFILE,
  type WorkspaceState,
} from "../conversation/workspace/workspace.ts";
import { PI } from "../models/programs/pi.ts";
import { FINDS } from "../models/scripted/answers.ts";
import type { OwnClient } from "../safety/auth/auth.ts";

/** Signs in as a browser does, or as one of Workstation's own programs. */
export async function signIn(
  url: string,
  tokenPath: string,
  kind?: OwnClient,
): Promise<string> {
  const token = (await readFile(tokenPath, "utf8")).trim();
  const link = await fetch(
    `${url}/api/login-links${kind === undefined ? "" : `?for=${kind}`}`,
    { method: "POST", headers: { authorization: `Bearer ${token}` } },
  );
  const { url: loginUrl } = (await link.json()) as { url: string };
  const response = await fetch(loginUrl, { redirect: "manual" });
  const cookie = response.headers.get("set-cookie");
  if (response.status !== 303 || cookie === null) {
    throw new Error(`sign-in failed: ${response.status}`);
  }
  return cookie.split(";")[0] ?? "";
}

/** Calls the API as the signed-in web app does. `to` is asked each time, so a test may restart its Core. */
export function client(to: () => { url: string; cookie: string }) {
  return async <T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }> => {
    const { url, cookie } = to();
    const response = await fetch(`${url}${path}`, {
      method,
      headers: {
        cookie,
        origin: url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      body: (response.status === 204 ? undefined : await response.json()) as T,
    };
  };
}

/** The coordinator's real instructions in a workspace with nothing else in it. */
export function athenaInstructions(
  profile: Workspace["profile"] = DEFAULT_PROFILE,
): string {
  const athena = {
    id: 1,
    title: profile.name,
    titled: true,
    createdAt: 0,
    updatedAt: 0,
  };
  return instructionsFor(
    {
      coordinator: athena.id,
      profile,
      projects: [],
      sections: [],
      conversations: [athena],
    } as unknown as WorkspaceState,
    athena,
    PI,
  );
}

/** A conversation's address; without an ID, the coordinator's. */
export async function conversationUrl(
  url: string,
  cookie: string,
  conversation?: number,
): Promise<string> {
  if (conversation !== undefined)
    return `${url}/api/conversations/${conversation}`;
  const response = await fetch(`${url}/api/workspace`, { headers: { cookie } });
  if (!response.ok) throw new Error(`workspace failed: ${response.status}`);
  const workspace = (await response.json()) as Workspace;
  return `${url}/api/conversations/${workspace.coordinator}`;
}

export async function send(
  url: string,
  cookie: string,
  clientId: string,
  text: string,
  conversation?: number,
): Promise<SendResult> {
  const base = await conversationUrl(url, cookie, conversation);
  const response = await fetch(`${base}/messages`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ clientId, text }),
  });
  if (!response.ok) throw new Error(`send failed: ${response.status}`);
  return (await response.json()) as SendResult;
}

export async function page(
  url: string,
  cookie: string,
  query = "",
  conversation?: number,
): Promise<Page> {
  const base = await conversationUrl(url, cookie, conversation);
  const response = await fetch(`${base}/messages${query}`, {
    headers: { cookie },
  });
  if (!response.ok) throw new Error(`page failed: ${response.status}`);
  return (await response.json()) as Page;
}

/**
 * Every item of the conversation, oldest first, read page by page, without the scripted model's looking for a tool it
 * was not sent.
 */
export async function allItems(
  url: string,
  cookie: string,
  limit = 10,
  conversation?: number,
): Promise<Item[]> {
  const items: Item[] = [];
  let before: number | undefined;
  do {
    const query = `?limit=${limit}${before === undefined ? "" : `&before=${before}`}`;
    const next = await page(url, cookie, query, conversation);
    items.unshift(...next.items);
    before = next.before;
  } while (before !== undefined);
  return items.filter((item) =>
    item.kind === "toolResult"
      ? !item.callId.startsWith(FINDS)
      : item.kind !== "assistant" ||
        !item.blocks.some(
          (block) =>
            block.type === "toolCall" && block.callId.startsWith(FINDS),
        ),
  );
}

/** How much longer than on a computer with nothing else to do: several checkouts may be tested at once. */
const PATIENCE = 4;

export async function until<T>(
  check: () => Promise<T | undefined> | T | undefined,
  timeoutMs = 20_000,
  what = "condition",
): Promise<T> {
  const deadline = Date.now() + timeoutMs * PATIENCE;
  for (;;) {
    const value = await check();
    if (value !== undefined && value !== false) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** One SSE connection: collects events and lets a test wait for one. */
export class EventStream {
  readonly events: ServerEvent[] = [];
  readonly #controller = new AbortController();
  readonly #done: Promise<void>;

  private constructor(body: ReadableStream<Uint8Array>) {
    this.#done = this.#read(body);
  }

  static async open(
    url: string,
    cookie: string,
    conversation?: number,
  ): Promise<EventStream> {
    const controller = new AbortController();
    const query =
      conversation === undefined ? "" : `?conversation=${conversation}`;
    const response = await fetch(`${url}/api/events${query}`, {
      headers: { cookie },
      signal: controller.signal,
    });
    if (!response.ok || response.body === null) {
      throw new Error(`events failed: ${response.status}`);
    }
    const stream = new EventStream(response.body);
    stream.#controller.signal.addEventListener("abort", () =>
      controller.abort(),
    );
    return stream;
  }

  async #read(body: ReadableStream<Uint8Array>): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for await (const chunk of body) {
        buffer += decoder.decode(chunk, { stream: true });
        let end = buffer.indexOf("\n\n");
        while (end !== -1) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = block
            .split("\n")
            .filter((line) => line.startsWith("data: "))
            .map((line) => line.slice("data: ".length))
            .join("\n");
          if (data !== "") this.events.push(JSON.parse(data) as ServerEvent);
          end = buffer.indexOf("\n\n");
        }
      }
    } catch {
      // Closed by the test, or the server went away.
    }
  }

  /** Waits for the first event, from index `from`, that `match` accepts. */
  async next<T extends ServerEvent["type"]>(
    type: T,
    match: (event: Extract<ServerEvent, { type: T }>) => boolean = () => true,
    timeoutMs = 20_000,
    from = 0,
  ): Promise<Extract<ServerEvent, { type: T }>> {
    return until(
      () =>
        this.events
          .slice(from)
          .find(
            (event): event is Extract<ServerEvent, { type: T }> =>
              event.type === type &&
              match(event as Extract<ServerEvent, { type: T }>),
          ),
      timeoutMs,
      `a ${type} event`,
    );
  }

  /** The partial answer as a client builds it from `text` events. */
  answerText(): string {
    let text = "";
    let generation = "";
    for (const event of this.events) {
      const live =
        event.type === "snapshot"
          ? event.text
          : event.type === "text"
            ? event.text
            : undefined;
      if (live === undefined) continue;
      if (live.offset === 0 || live.generation !== generation) text = live.text;
      else text += live.text;
      generation = live.generation;
    }
    return text;
  }

  /** Resolves once the server ends the stream. */
  async closed(): Promise<void> {
    await this.#done;
  }

  async close(): Promise<void> {
    this.#controller.abort();
    await this.#done;
  }
}

export function assistantText(item: Item | undefined): string {
  if (item?.kind !== "assistant") return "";
  return item.blocks
    .map((block) => (block.type === "text" ? block.text.text : ""))
    .join("");
}
