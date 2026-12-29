// Messages on their way to Core. Each has an ID of its own, and Core runs none twice, so one can be sent again safely.
import { randomUUID } from "expo-crypto";
import type { Chat } from "./chat";
import { request } from "./server";
import { createStore } from "./store";

export type Outgoing = {
  conversationId: number;
  clientId: string;
  text: string;
  state: "sending" | "sent" | "failed" | "asks";
  /** Why it failed, or what a hook wants to know first. */
  why?: string;
};

export const outbox = createStore<readonly Outgoing[]>([]);

const change = (clientId: string, to: Partial<Outgoing>) =>
  outbox.set(
    outbox
      .get()
      .map((item) => (item.clientId === clientId ? { ...item, ...to } : item)),
  );

async function post(item: Outgoing, confirmed: boolean): Promise<void> {
  const { conversationId, clientId, text } = item;
  change(clientId, { state: "sending" });
  const answer = await request(
    "POST",
    `/api/conversations/${conversationId}/messages`,
    { clientId, text, ...(confirmed ? { confirmed } : {}) },
  );
  if (answer.ok) change(clientId, { state: "sent" });
  else
    change(clientId, {
      state: answer.status === 428 ? "asks" : "failed",
      why: answer.problem,
    });
}

export function send(conversationId: number, text: string): void {
  const item: Outgoing = {
    conversationId,
    clientId: randomUUID(),
    text,
    state: "sending",
  };
  outbox.set([...outbox.get(), item]);
  void post(item, false);
}

/** Sends one again that failed, or that a hook asked about, which this says yes to. */
export const sendAgain = (item: Outgoing): void =>
  void post(item, item.state === "asks");

export const drop = (clientId: string): void =>
  outbox.set(outbox.get().filter((item) => item.clientId !== clientId));

/** Drops what the conversation shows by itself now. */
export function settle({ items, live }: Chat): void {
  const known = new Set<string | undefined>([
    ...items.map((item) => (item.kind === "user" ? item.clientId : undefined)),
    ...live.queued.map((item) => item.clientId),
  ]);
  const next = outbox.get().filter((item) => !known.has(item.clientId));
  if (next.length !== outbox.get().length) outbox.set(next);
}
