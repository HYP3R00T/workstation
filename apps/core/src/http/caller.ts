// Who a request comes from: this computer, the private network or the home network, a browser or a program, and with
// which sign-in.
import type { IncomingMessage } from "node:http";
import { SESSION_COOKIE } from "@workstation/protocol/names";
import { phoneAddress } from "../base/storage/phone-address.ts";
import { webIsOn } from "../base/storage/web-switch.ts";
import { cookieAt, readCookie, type SessionInfo } from "../safety/auth/auth.ts";
import { byHomeNetwork } from "./home-network.ts";
import type { HttpOptions } from "./options.ts";

export class Callers {
  readonly #options: HttpOptions;

  constructor(options: HttpOptions) {
    this.#options = options;
  }

  /** Whether a request came by the owner's private network (base/storage/phone-address.ts). */
  #byPrivateNetwork(req: IncomingMessage): boolean {
    const phone = phoneAddress(this.#options.machineHome);
    return (
      !byHomeNetwork(req) &&
      phone !== undefined &&
      new URL(phone).host === req.headers.host
    );
  }

  /** The address a request came from on the home network, or undefined when it came another way. */
  atHome(req: IncomingMessage): string | undefined {
    return byHomeNetwork(req) ? (req.socket.remoteAddress ?? "") : undefined;
  }

  /** Whether it came from another device, or may have. */
  fromAfar(req: IncomingMessage): boolean {
    return byHomeNetwork(req) || this.#byPrivateNetwork(req);
  }

  /** The origins a request may name: those of the way it came by. */
  originsFor(req: IncomingMessage): string[] {
    if (byHomeNetwork(req)) return this.#options.home.origins;
    const phone = phoneAddress(this.#options.machineHome);
    return phone !== undefined && this.#byPrivateNetwork(req)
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
    return `${this.#cookieName(req)}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}${this.fromAfar(req) ? "; Secure" : ""}`;
  }

  #cookieName(req: IncomingMessage): string {
    return cookieAt(
      this.#options.sessionCookie?.() ?? SESSION_COOKIE,
      req.headers.host ?? "",
      this.#options.address.page,
    );
  }
}
