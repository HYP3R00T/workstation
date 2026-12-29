// Who a request comes from: this computer or the owner's phone, a browser or a program, and with which sign-in.
import type { IncomingMessage } from "node:http";
import { SESSION_COOKIE } from "@workstation/protocol/names";
import { phoneAddress } from "../base/storage/phone-address.ts";
import { webIsOn } from "../base/storage/web-switch.ts";
import { cookieAt, readCookie, type SessionInfo } from "../safety/auth/auth.ts";
import type { HttpOptions } from "./options.ts";

export class Callers {
  readonly #options: HttpOptions;

  constructor(options: HttpOptions) {
    this.#options = options;
  }

  /** Whether a request came by the owner's private network (base/storage/phone-address.ts). */
  fromPhone(req: IncomingMessage): boolean {
    const phone = phoneAddress(this.#options.machineHome);
    return phone !== undefined && new URL(phone).host === req.headers.host;
  }

  /** The origins a request may name: this computer's, or the phone's address when it came by that. */
  originsFor(req: IncomingMessage): string[] {
    const phone = phoneAddress(this.#options.machineHome);
    return phone !== undefined && this.fromPhone(req)
      ? [phone]
      : this.#options.address.origins();
  }

  hostAllowed(req: IncomingMessage): boolean {
    return this.originsFor(req).some(
      (origin) => new URL(origin).host === req.headers.host,
    );
  }

  sessionOf(req: IncomingMessage): SessionInfo | undefined {
    return this.#options.auth.session(this.secretOf(req));
  }

  /** What its session cookie holds. */
  secretOf(req: IncomingMessage): string | undefined {
    return readCookie(req.headers.cookie, this.#cookieName(req));
  }

  /** Whether a request may be answered: a browser's only while the browser version is on. */
  welcome(req: IncomingMessage): boolean {
    return (
      webIsOn(this.#options.machineHome) ||
      this.sessionOf(req)?.kind !== undefined
    );
  }

  cookieFor(req: IncomingMessage, session: string, expiresAt: number): string {
    return this.#cookie(
      req,
      session,
      Math.floor((expiresAt - Date.now()) / 1000),
    );
  }

  /** The cookie that takes a session away. */
  endedCookie(req: IncomingMessage): string {
    return this.#cookie(req, "", 0);
  }

  #cookie(req: IncomingMessage, value: string, seconds: number): string {
    return `${this.#cookieName(req)}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}${this.fromPhone(req) ? "; Secure" : ""}`;
  }

  #cookieName(req: IncomingMessage): string {
    return cookieAt(
      this.#options.sessionCookie?.() ?? SESSION_COOKIE,
      req.headers.host ?? "",
      this.#options.address.page,
    );
  }
}
