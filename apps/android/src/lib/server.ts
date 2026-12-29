// The computer this phone is signed in to, and requests to its Core. The sign-in itself is a cookie, which Android keeps
// for the app; the key beside it goes with every change (apps/core/src/safety/auth/auth.ts).

import type {
  AskedSignIn,
  ClaimedSignIn,
  PageKey,
} from "@workstation/protocol";
import { PAGE_KEY, PAGE_KEY_PATH } from "@workstation/protocol/names";
import { getRandomBytes } from "expo-crypto";
import { keep } from "./keep";
import { createStore } from "./store";

export type Server = { origin: string; key: string };

const KEPT = "workstation.server";

function kept(): Server | undefined {
  try {
    return JSON.parse(keep.get(KEPT) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

/** Undefined while the phone is not signed in. */
export const server = createStore<Server | undefined>(kept());

/** Why the phone is signed out, for the screen that signs it in. */
export const signedOut = createStore<string | undefined>(undefined);

export function forgetServer(why?: string): void {
  void keep.drop(KEPT);
  signedOut.set(why);
  server.set(undefined);
}

export type Answer<T> =
  | { ok: true; value: T }
  /** `status` is 0 when Core did not answer at all. */
  | { ok: false; status: number; problem: string };

const NO_ANSWER =
  "Your computer did not answer. Is it on, and is Tailscale on here?";

async function ask<T>(
  origin: string,
  method: string,
  path: string,
  body?: unknown,
  key?: string,
): Promise<Answer<T>> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20_000);
  try {
    const response = await fetch(origin + path, {
      method,
      credentials: "include",
      signal: stop.signal,
      headers: {
        ...(key === undefined ? {} : { [PAGE_KEY]: key }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value: unknown = await response.json().catch(() => undefined);
    if (response.ok) return { ok: true, value: value as T };
    return {
      ok: false,
      status: response.status,
      problem:
        (value as { error?: string } | undefined)?.error ??
        `Workstation answered ${response.status}.`,
    };
  } catch (error) {
    // Only in the phone's log: what it says helps nobody on screen.
    console.warn(`${method} ${path.split("?")[0]}: ${String(error)}`);
    return { ok: false, status: 0, problem: NO_ANSWER };
  } finally {
    clearTimeout(timer);
  }
}

/** Asks Core something, or has it change something. */
export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer<T>> {
  const now = server.get();
  if (now === undefined)
    return { ok: false, status: 401, problem: "This phone is signed out." };
  const answer = await ask<T>(now.origin, method, path, body, now.key);
  if (!answer.ok && answer.status === 401 && server.get() === now)
    forgetServer("This phone was signed out. Sign in again.");
  return answer;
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

/** Asks a computer to let this phone in. */
export async function askToSignIn(
  origin: string,
): Promise<Answer<AskedSignIn>> {
  const answer = await ask<AskedSignIn>(origin, "POST", "/api/sign-in-asks");
  if (answer.ok)
    return typeof answer.value?.code === "string"
      ? answer
      : { ok: false, status: 200, problem: "That is not Workstation." };
  if (answer.status === 421)
    return {
      ...answer,
      problem: `Workstation does not know this address yet. On your computer, run: workstation phone ${origin}`,
    };
  return answer;
}

export const claimSignIn = (origin: string, secret: string) =>
  ask<ClaimedSignIn>(origin, "POST", "/api/sign-in-asks/claim", { secret });

/** Takes the sign-in the owner allowed. Resolves to the problem to show, or undefined when the phone is signed in. */
export async function takeSignIn(
  origin: string,
  login: string,
): Promise<string | undefined> {
  // What it answers is the page, or a way to it; the cookie that comes along is what counts.
  await ask(origin, "GET", `/login?code=${encodeURIComponent(login)}`);
  const key = Array.from(getRandomBytes(32), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const held = await ask(
    origin,
    "POST",
    PAGE_KEY_PATH,
    { key } satisfies PageKey,
    key,
  );
  if (!held.ok) return `Signing in did not work: ${held.problem}`;
  keep.set(KEPT, JSON.stringify({ origin, key } satisfies Server));
  signedOut.set(undefined);
  server.set({ origin, key });
  return undefined;
}
