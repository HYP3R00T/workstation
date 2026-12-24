// Who may use Core's web address.
//
// - The owner token is a random secret in `core/token`, readable only by the owner. Programs that can read it, such as
//   `workstation login`, prove they are the owner by sending it as a bearer token. It is never a browser cookie.
// - A login link carries a one-time code: single use, valid for five minutes. Opening it gives that browser its own
//   session, an HttpOnly cookie. Core keeps only a hash of each session, so the sessions file grants nothing if read.
// - A browser sends its cookie to every port of this computer, so also to a page an agent serves on 127.0.0.1. The
//   cookie alone therefore only reads: the first page that opens with a session takes a key, keeps it for its own
//   address, and sends it with every change.
// - A new sign-in gives no yes while a window that may is open: it waits for that window to allow it. One that a program
//   made with the owner token (`command`) waits always.
// - A browser without a sign-in can ask for one, and the owner allows it in a window that may (asks.ts).
// - A sign-in lasts 30 days from the last day it changed something.
// - Sign-in attempts are rate limited.
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import type { AnsweredBy } from "@workstation/protocol";
import { SESSION_COOKIE } from "@workstation/protocol/names";
import { writePrivateFile } from "../storage/home.ts";
import { SignInAsks } from "./asks.ts";

/**
 * The session cookie's name for a Core whose machine folder is `home`. Browsers keep cookies per host, not per port,
 * so a second Core on the same host (a preview, a test copy) needs a name of its own, or signing in to it replaces the
 * first one's sign-in. Sessions belong to the machine folder, so the name follows it: the default folder keeps the
 * plain name (existing sign-ins stay valid), any other gets a short hash of its path.
 */
export function sessionCookieName(home: string, defaultHome: string): string {
  return home === defaultHome
    ? SESSION_COOKIE
    : `${SESSION_COOKIE}_${hash(home).slice(0, 12)}`;
}

/** The name at one address of a Core: its page's has the plain one, any other its port, for the same reason. */
export const cookieAt = (name: string, host: string, page: string): string => {
  const port = host.split(":")[1] ?? "80";
  return !URL.canParse(page) || (new URL(page).port || "80") === port
    ? name
    : `${name}_${port}`;
};

export const LOGIN_CODE_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** How much of that has to be over before it starts anew. */
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

const secret = (): string => randomBytes(32).toString("base64url");
const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

async function loadOrCreateToken(path: string): Promise<string> {
  try {
    const token = (await readFile(path, "utf8")).trim();
    if (token.length >= 32) return token;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const token = secret();
  await writePrivateFile(path, `${token}\n`);
  return token;
}

/** Allows `limit` events per `windowMs`, counted together for every caller: Core has one user, on one machine. */
export class RateLimit {
  readonly #times: number[] = [];
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** Counts one attempt; false when over the limit. */
  take(): boolean {
    const now = this.#now();
    while (
      this.#times.length > 0 &&
      (this.#times[0] ?? 0) <= now - this.#windowMs
    )
      this.#times.shift();
    if (this.#times.length >= this.#limit) return false;
    this.#times.push(now);
    return true;
  }
}

/** What signs in and is no browser: `web off` does not hold for these. Only who reads the owner token can ask for one. */
export const OWN_CLIENTS = ["command", "desktop", "phone"] as const;
export type OwnClient = (typeof OWN_CLIENTS)[number];
const CLIENTS = {
  command: "terminal",
  desktop: "desktop",
  phone: "phone",
} as const satisfies Record<OwnClient, AnsweredBy["client"]>;

type StoredSession = {
  /** Public, harmless ID, for listing and revoking. The secret is never stored. */
  id: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  /** What the browser said it was, for the list of signed-in browsers. */
  client: string;
  /** The hash of the page's key, once a page sent one. */
  page?: string;
  /** What signed in, when it is not a browser. */
  kind?: OwnClient;
  /** Good only in this preview, for the little a preview may do (http/preview-site.ts); ends with the sign-in `by`. */
  preview?: Pass;
  /** It was not allowed to give the owner's yes yet. */
  waits?: true;
  /** A program asked to be allowed. */
  asks?: true;
};

/** What a preview's page signs in with: which preview, and the sign-in that opened it. */
export type Pass = { id: string; by: string };

export type SessionInfo = Readonly<StoredSession>;

/** A sign-in as what it does names it, never with its secret. */
export const signedInAs = ({
  id,
  kind,
  createdAt,
}: SessionInfo): AnsweredBy => ({
  client: kind === undefined ? "browser" : CLIENTS[kind],
  session: id,
  signedInAt: createdAt,
});

/** Why a login code did not sign in. */
export type LoginFailure = "invalid" | "expired" | "used";

type StoredCode = {
  expiresAt: number;
  used: boolean;
  kind: OwnClient | undefined;
  preview: Pass | undefined;
  /** The owner said yes to it, so its sign-in does not wait. */
  allowed: boolean;
};

/** How often a session's "last seen" time is written to disk at most. */
const LAST_SEEN_SAVE_MS = 60_000;

export class Auth {
  /** Codes are kept for a while after use or expiry, so a second click can say why it failed. */
  readonly #codes = new Map<string, StoredCode>();
  readonly #sessions = new Map<string, StoredSession>();
  readonly #token: string;
  readonly #sessionsPath: string;
  readonly #now: () => number;
  #saveTimer: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<void> = Promise.resolve();
  readonly signIn: RateLimit;
  /** Apart from sign-ins, so that a program that asks all the time locks nobody out. */
  readonly asking: RateLimit;
  readonly asks: SignInAsks;
  /** Whether a sign-in has a window open now. Set by what keeps their lines. */
  isOpen: (id: string) => boolean = () => false;
  readonly #watchers = new Set<() => void>();

  private constructor(token: string, sessionsPath: string, now: () => number) {
    this.#token = token;
    this.#sessionsPath = sessionsPath;
    this.#now = now;
    this.signIn = new RateLimit(10, 60_000, now);
    this.asking = new RateLimit(10, 60_000, now);
    this.asks = new SignInAsks(now, () => this.changed());
  }

  static async open(options: {
    tokenPath: string;
    sessionsPath: string;
    now?: () => number;
  }): Promise<Auth> {
    const auth = new Auth(
      await loadOrCreateToken(options.tokenPath),
      options.sessionsPath,
      options.now ?? Date.now,
    );
    await auth.#loadSessions();
    return auth;
  }

  isOwnerToken(candidate: string | undefined): boolean {
    if (candidate === undefined) return false;
    const a = Buffer.from(candidate);
    const b = Buffer.from(this.#token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** A key that only shows a studio's media: its frame has no sign-in. The same after a restart. */
  mediaKey(studio: string): string {
    return createHmac("sha256", this.#token)
      .update(`media ${studio}`)
      .digest("base64url");
  }

  isMediaKey(studio: string, key: string): boolean {
    return hash(this.mediaKey(studio)) === hash(key);
  }

  /** A new one-time login code, for a browser unless it says for what. */
  issueCode(
    kind?: OwnClient,
    preview?: Pass,
    allowed = false,
  ): { code: string; expiresAt: number } {
    const now = this.#now();
    for (const [key, stored] of this.#codes) {
      if (stored.expiresAt + LOGIN_CODE_TTL_MS <= now) this.#codes.delete(key);
    }
    const code = secret();
    const expiresAt = now + LOGIN_CODE_TTL_MS;
    this.#codes.set(hash(code), {
      expiresAt,
      used: false,
      kind,
      preview,
      allowed,
    });
    return { code, expiresAt };
  }

  /** Spends a login code and starts a session for `client`: in the preview the code is for, or in none. */
  async redeem(
    code: string,
    client = "unknown browser",
    preview?: string,
  ): Promise<
    | { ok: true; session: string; id: string; expiresAt: number }
    | { ok: false; reason: LoginFailure }
  > {
    const stored = this.#codes.get(hash(code));
    if (stored === undefined || stored.preview?.id !== preview)
      return { ok: false, reason: "invalid" };
    if (stored.used) return { ok: false, reason: "used" };
    if (stored.expiresAt <= this.#now())
      return { ok: false, reason: "expired" };
    stored.used = true;
    const session = secret();
    const now = this.#now();
    const info: StoredSession = {
      id: randomBytes(8).toString("hex"),
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      lastSeenAt: now,
      client: client.slice(0, 300),
      ...(stored.kind === undefined ? {} : { kind: stored.kind }),
      ...(stored.preview === undefined ? {} : { preview: stored.preview }),
      // The first there is has nobody to ask.
      ...(stored.kind === "command" ||
      (!stored.allowed && this.list().some((one) => !one.waits))
        ? { waits: true }
        : {}),
    };
    this.#sessions.set(hash(session), info);
    await this.#saveSessions();
    this.changed();
    return { ok: true, session, id: info.id, expiresAt: info.expiresAt };
  }

  /** The session a cookie names, if it is valid there: in this preview, or in none. Marks it as seen now. */
  session(
    secret: string | undefined,
    preview?: string,
  ): SessionInfo | undefined {
    if (secret === undefined || secret === "") return undefined;
    const stored = this.#sessions.get(hash(secret));
    if (
      stored === undefined ||
      stored.expiresAt <= this.#now() ||
      stored.preview?.id !== preview
    )
      return undefined;
    stored.lastSeenAt = this.#now();
    this.#saveSoon();
    return stored;
  }

  /** Starts the 30 days of a sign-in anew, once a day at most: when it ends then, or undefined when nothing changed. */
  async renew({ id }: SessionInfo): Promise<number | undefined> {
    const stored = this.#find(id);
    const until = this.#now() + SESSION_TTL_MS;
    if (
      stored === undefined ||
      stored.preview !== undefined ||
      stored.kind === "command" ||
      stored.expiresAt + RENEW_AFTER_MS > until
    )
      return undefined;
    stored.expiresAt = until;
    await this.#saveSessions();
    return until;
  }

  isSession(secret: string | undefined): boolean {
    return this.session(secret) !== undefined;
  }

  /** Takes the key the page of a session made. The first one holds: false for another. */
  async holdPage(id: string, key: string): Promise<boolean> {
    const stored = this.#find(id);
    if (stored === undefined) return false;
    if (stored.page === undefined) {
      stored.page = hash(key);
      await this.#saveSessions();
    }
    return stored.page === hash(key);
  }

  /** Whether a change comes from the page that holds the session's key. Before a page took one, any may. */
  isPage(session: SessionInfo, key: string | undefined): boolean {
    return session.page === undefined || hash(key ?? "") === session.page;
  }

  /**
   * Whether what this sign-in says and presses is the owner's yes. One that waits gives none while a window that may
   * is open, which can allow it; without one there is nobody to ask, and only a program goes on waiting.
   */
  mayAnswer({ id, kind, waits }: SessionInfo): boolean {
    if (waits !== true) return true;
    if (kind === "command") return false;
    return !this.isAnyoneThere(id);
  }

  /** Whether a window that may give the owner's yes is open, other than `except`. */
  isAnyoneThere(except?: string): boolean {
    return this.list().some(
      (one) => one.id !== except && one.waits !== true && this.isOpen(one.id),
    );
  }

  /** The sign-ins to ask the owner about: every new one, and a program that asked and is still there. */
  waiting(): SessionInfo[] {
    return this.list().filter(
      (one) =>
        one.waits &&
        (one.kind !== "command" || (one.asks && this.isOpen(one.id))),
    );
  }

  /** A program asks the owner to let it answer here. */
  ask(id: string): void {
    const stored = this.#find(id);
    if (stored?.waits !== true) return;
    stored.asks = true;
    this.changed();
  }

  /** The owner allows a sign-in; false when it is gone. */
  async allow(id: string): Promise<boolean> {
    const stored = this.#find(id);
    if (stored === undefined || stored.preview !== undefined) return false;
    delete stored.waits;
    delete stored.asks;
    await this.#saveSessions();
    this.changed();
    return true;
  }

  /** Runs `then` whenever a sign-in comes, goes, asks or is allowed. */
  watch(then: () => void): () => void {
    this.#watchers.add(then);
    return () => this.#watchers.delete(then);
  }

  /** Something about the sign-ins or their windows changed. */
  changed(): void {
    for (const then of this.#watchers) then();
  }

  #find(id: string): StoredSession | undefined {
    return [...this.#sessions.values()].find((one) => one.id === id);
  }

  /** Every valid session, newest first. A preview's belongs to the one that opened it. */
  list(): SessionInfo[] {
    const now = this.#now();
    return [...this.#sessions.values()]
      .filter((stored) => stored.expiresAt > now && !stored.preview)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Ends a session by its public ID, with the previews it opened. Gives the IDs of all that ended. */
  revoke(id: string): Promise<string[]> {
    return this.#end((one) => one.id === id || one.preview?.by === id);
  }

  /** Ends every sign-in to a preview, and the links to it that nobody opened. */
  endPreview(id: string): Promise<string[]> {
    for (const [key, { preview }] of this.#codes)
      if (preview?.id === id) this.#codes.delete(key);
    return this.#end((one) => one.preview?.id === id);
  }

  async #end(which: (one: StoredSession) => boolean): Promise<string[]> {
    const ended = [...this.#sessions].filter(([, one]) => which(one));
    for (const [key] of ended) this.#sessions.delete(key);
    if (ended.length > 0) await this.#saveSessions();
    this.changed();
    return ended.map(([, { id }]) => id);
  }

  /** Writes pending "last seen" times now; called on shutdown. */
  async flush(): Promise<void> {
    if (this.#saveTimer === undefined) return;
    clearTimeout(this.#saveTimer);
    this.#saveTimer = undefined;
    await this.#saveSessions();
  }

  #saveSoon(): void {
    if (this.#saveTimer !== undefined) return;
    this.#saveTimer = setTimeout(() => {
      this.#saveTimer = undefined;
      void this.#saveSessions().catch(() => {});
    }, LAST_SEEN_SAVE_MS);
    this.#saveTimer.unref();
  }

  async #loadSessions(): Promise<void> {
    let text: string;
    try {
      text = await readFile(this.#sessionsPath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    const stored = JSON.parse(text) as Record<string, Partial<StoredSession>>;
    const now = this.#now();
    for (const [key, session] of Object.entries(stored)) {
      if ((session.expiresAt ?? 0) <= now) continue;
      const createdAt = session.createdAt ?? now;
      this.#sessions.set(key, {
        id: session.id ?? randomBytes(8).toString("hex"),
        createdAt,
        expiresAt: session.expiresAt ?? now,
        lastSeenAt: session.lastSeenAt ?? createdAt,
        client: session.client ?? "unknown browser",
        ...(session.page === undefined ? {} : { page: session.page }),
        ...(session.kind === undefined ? {} : { kind: session.kind }),
        ...(session.waits === true || session.kind === "command"
          ? { waits: true }
          : {}),
      });
    }
  }

  /** Writes the sessions file; writes run one after another, each with the newest state. No preview outlives Core. */
  #saveSessions(): Promise<void> {
    const run = this.#saving.then(() =>
      writePrivateFile(
        this.#sessionsPath,
        `${JSON.stringify(Object.fromEntries([...this.#sessions].filter(([, one]) => !one.preview)), null, 2)}\n`,
      ),
    );
    this.#saving = run.catch(() => {});
    return run;
  }
}

/** Reads one cookie from a `Cookie` header. */
export function readCookie(
  header: string | undefined,
  name: string,
): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name)
      return part.slice(index + 1).trim();
  }
  return undefined;
}
