// The computer this phone is signed in to, where it is reached now, and requests to its Core. The sign-in itself is a
// cookie, which Android keeps for the app; the key beside it goes with every change (apps/core/src/safety/auth/auth.ts).

import type {
  AskedSignIn,
  ClaimedSignIn,
  ConnectAddresses,
  PageKey,
  Session,
} from "@workstation/protocol";
import { PAGE_KEY, PAGE_KEY_PATH } from "@workstation/protocol/names";
import { getRandomBytes } from "expo-crypto";
import { keep } from "./keep";
import { phone } from "./phone";
import { createStore } from "./store";
import {
  type Computer,
  cookieFor,
  endedCookies,
  originsOf,
  pinsOf,
  withAddresses,
} from "./ways";

export type Server = { computer: Computer; key: string };

const KEPT = "workstation.server";

type Kept = Server & {
  /** The address that was used last. */
  at: string;
};

function kept(): Kept | undefined {
  try {
    const said = JSON.parse(keep.get(KEPT) ?? "null");
    if (said === null) return undefined;
    // Before there were two ways, the one address was all there was to know.
    if (typeof said.origin === "string")
      return {
        computer: {
          name: said.origin.replace(/^https?:\/\//, ""),
          home: [],
          away: said.origin,
        },
        key: said.key,
        at: said.origin,
      };
    return said;
  } catch {
    return undefined;
  }
}

const before = kept();
phone.trust(pinsOf([before?.computer]));

/** Undefined while the phone is not signed in. */
export const server = createStore<Server | undefined>(
  before && { computer: before.computer, key: before.key },
);

/** The address of the computer that is used now (way.ts). Empty while the phone is not signed in. */
export const origin = createStore<string>(before?.at ?? "");

function remember({ computer, key }: Server, at: string): void {
  keep.set(KEPT, JSON.stringify({ computer, key, at } satisfies Kept));
}

/** Why the phone is signed out, for the screen that signs it in. */
export const signedOut = createStore<string | undefined>(undefined);

/** Resolves when nothing of the sign-in is left: only then may another be kept. */
export async function forgetServer(why?: string): Promise<void> {
  const now = server.get();
  const dropped = keep.drop(KEPT);
  signedOut.set(why);
  server.set(undefined);
  origin.set("");
  if (now !== undefined) await dropCookies(now.computer);
  await dropped;
}

async function dropCookies(computer: Computer): Promise<void> {
  for (const at of originsOf(computer))
    for (const cookie of endedCookies(await phone.cookiesAt(at)))
      await phone.setCookie(at, cookie);
}

/** Goes on at another address of the same computer, signed in there too. */
export async function moveTo(next: string): Promise<void> {
  const now = server.get();
  const from = origin.get();
  if (now === undefined || next === from) return;
  const cookie = cookieFor(await phone.cookiesAt(from), from, next);
  if (cookie === undefined) return;
  await phone.setCookie(next, cookie);
  if (server.get()?.key !== now.key) return;
  remember(server.get() ?? now, next);
  origin.set(next);
}

/** Keeps where the computer says it is now. True when that is news. */
export function learn(told: ConnectAddresses): boolean {
  const now = server.get();
  if (now === undefined) return false;
  const computer = withAddresses(now.computer, told);
  if (JSON.stringify(computer) === JSON.stringify(now.computer)) return false;
  const next = { ...now, computer };
  phone.trust(pinsOf([computer]));
  remember(next, origin.get());
  server.set(next);
  return true;
}

export type Answer<T> =
  | { ok: true; value: T }
  /** `status` is 0 when Core did not answer at all. */
  | { ok: false; status: number; problem: string };

const NO_ANSWER = "Your computer did not answer. Is it on?";
const LONGEST_MS = 20_000;
/** Long enough for the first word over a slow connection. */
const PROBE_MS = 6000;

async function ask<T>(
  at: string,
  method: string,
  path: string,
  body?: unknown,
  key?: string,
  longest = LONGEST_MS,
): Promise<Answer<T>> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), longest);
  try {
    const response = await fetch(at + path, {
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

/**
 * Whether the computer answers at this address, signed in or not. With the page key it also starts the 30 days of the
 * sign-in anew.
 */
export async function answersAt(at: string, key?: string): Promise<boolean> {
  const answer = await ask(at, "GET", "/api/session", undefined, key, PROBE_MS);
  return answer.ok || answer.status === 401;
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
  const at = origin.get();
  const answer = await ask<T>(at, method, path, body, now.key);
  if (
    !answer.ok &&
    answer.status === 401 &&
    server.get()?.key === now.key &&
    origin.get() === at
  )
    void forgetServer("This phone was signed out. Sign in again.");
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
export async function askToSignIn(at: string): Promise<Answer<AskedSignIn>> {
  const answer = await ask<AskedSignIn>(at, "POST", "/api/sign-in-asks");
  if (answer.ok)
    return typeof answer.value?.code === "string"
      ? answer
      : { ok: false, status: 200, problem: "That is not Workstation." };
  if (answer.status === 421)
    return {
      ...answer,
      problem: `Workstation does not know this address yet. On your computer, run: workstation phone ${at}`,
    };
  return answer;
}

export const claimSignIn = (at: string, secret: string) =>
  ask<ClaimedSignIn>(at, "POST", "/api/sign-in-asks/claim", { secret });

/** A phone that is signed in, before the app opens on it. */
export type SignedIn = {
  server: Server;
  at: string;
  /** It gives no yes until the owner presses Allow in a window. */
  waits: boolean;
};

/** Signs in at an address with a code that is good once. */
export async function signIn(
  computer: Computer,
  at: string,
  code: string,
): Promise<Answer<SignedIn>> {
  // What it answers is the page, or a way to it; the cookie that comes along is what counts.
  await ask(at, "GET", `/login?code=${encodeURIComponent(code)}`);
  const key = Array.from(getRandomBytes(32), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const held = await ask(
    at,
    "POST",
    PAGE_KEY_PATH,
    { key } satisfies PageKey,
    key,
  );
  if (!held.ok)
    return held.status === 401
      ? {
          ...held,
          problem:
            "This code was used already, or it is older than five minutes. Show a new one on your computer.",
        }
      : { ...held, problem: `Signing in did not work: ${held.problem}` };
  // Kept at once: an app that is closed before it is opened on the computer is signed in all the same.
  remember({ computer, key }, at);
  return {
    ok: true,
    value: {
      server: { computer, key },
      at,
      waits: (await sessionOf(at, key))?.waits === true,
    },
  };
}

/** What the computer says about the sign-in with this key; undefined when it does not answer. */
export async function sessionOf(
  at: string,
  key: string,
): Promise<Session | undefined> {
  const answer = await ask<Session>(at, "GET", "/api/session", undefined, key);
  return answer.ok ? answer.value : undefined;
}

/** Opens the app on that computer. What was signed in before is left. */
export function enter({ server: next, at }: SignedIn): void {
  phone.trust(pinsOf([next.computer]));
  remember(next, at);
  signedOut.set(undefined);
  origin.set(at);
  server.set(next);
}
