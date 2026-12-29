// The one way the page calls Core's HTTP API: `request` for the whole answer, `read` for a value where a failure only
// means there is none, and `call` for a change where only the problem matters. In a component, useFetched
// (use-fetched.ts) reads a value and keeps it fresh. Live events come over lib/live.ts.

import { forgetAnswers } from "./kept-answers.ts";
import { pageHeaders } from "./page-key.ts";

export type Answer<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      /** What to show: Core's own words, or that it did not answer. */
      problem: string;
      /** 0 when Core did not answer at all. */
      status: number;
      /** What Core sent with the refusal. */
      body?: unknown;
    };

/** Asks the person about a message a hook held back; the page fills this in (app/news/HookQuestion.tsx). */
export const hookQuestions: { ask: (why: string) => Promise<boolean> } = {
  ask: async () => false,
};

/** Posts that only ask. After any other, what was read before may be old. */
const ASKS = new Set(["/api/prompt-preview"]);

/** The same request with the person's yes in its message. */
function confirmed(body: unknown): unknown {
  const { message } = body as { message?: object };
  return message === undefined
    ? { ...(body as object), confirmed: true }
    : { ...(body as object), message: { ...message, confirmed: true } };
}

/** `body` goes as JSON, and a Blob as it is. */
export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer<T>> {
  const response = await fetch(path, {
    method,
    headers: {
      ...(method === "GET" ? {} : pageHeaders()),
      ...(body === undefined
        ? {}
        : {
            "content-type":
              body instanceof Blob ? body.type : "application/json",
          }),
    },
    ...(body === undefined
      ? {}
      : { body: body instanceof Blob ? body : JSON.stringify(body) }),
  }).catch(() => undefined);
  if (response === undefined)
    return {
      ok: false,
      problem: "Core did not answer. Is it running?",
      status: 0,
    };
  const value = (await response.json().catch(() => undefined)) as unknown;
  if (method !== "GET" && !ASKS.has(path)) forgetAnswers();
  if (response.ok) return { ok: true, value: value as T };
  // Only a hook answers so: it wants the person's word first.
  if (
    response.status === 428 &&
    (await hookQuestions.ask((value as { error?: string }).error ?? ""))
  )
    return request<T>(method, path, confirmed(body));
  return {
    ok: false,
    problem:
      (value as { error?: string } | undefined)?.error ??
      `Core answered ${response.status}.`,
    status: response.status,
    body: value,
  };
}

/** What a GET answers, or undefined when it failed. */
export async function read<T>(path: string): Promise<T | undefined> {
  const answer = await request<T>("GET", path);
  return answer.ok ? answer.value : undefined;
}

/** Makes a change; resolves undefined when it worked, or the problem to show. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<string | undefined> {
  const answer = await request(method, path, body);
  return answer.ok ? undefined : answer.problem;
}

/** Makes something Core gives an ID; resolves to the ID or the problem to show. */
export async function create(
  path: string,
  body: unknown,
): Promise<{ id: number } | { error: string }> {
  const answer = await request<{ id: number }>("POST", path, body);
  return answer.ok ? { id: answer.value.id } : { error: answer.problem };
}

/** Asks Core to summarize a conversation's older messages now; resolves to a problem to show, or undefined when it did. */
export async function compactConversation(
  id: number | undefined,
  instructions?: string,
): Promise<string | undefined> {
  const answer = await request<{ compacted?: boolean }>(
    "POST",
    `/api/conversations/${id}/compact`,
    instructions === undefined ? {} : { instructions },
  );
  if (!answer.ok) return answer.problem;
  return answer.value.compacted === false
    ? "There is too little to summarize yet."
    : undefined;
}
