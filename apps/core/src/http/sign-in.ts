// Signing in: the login link, asking for one in a browser, and what only the owner token may ask for.
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  type AskedSignIn,
  type ClaimedSignIn,
  ClaimSignIn,
  type LoginLink,
} from "@workstation/protocol";
import { OWN_CLIENTS } from "../safety/auth/auth.ts";
import type { Callers } from "./caller.ts";
import type { HttpOptions } from "./options.ts";
import { parse, readJson, sendError, sendJson } from "./wire.ts";

export class SignIn {
  readonly #options: Pick<HttpOptions, "auth" | "address" | "log">;
  readonly #callers: Callers;

  constructor(
    options: Pick<HttpOptions, "auth" | "address" | "log">,
    callers: Callers,
  ) {
    this.#options = options;
    this.#callers = callers;
  }

  async login(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    // The page shows why a sign-in failed; the reason goes in the address, never the code.
    const back = (reason: string) => {
      res.writeHead(303, {
        location: `/?login=${reason}`,
        "cache-control": "no-store",
      });
      res.end();
    };
    if (!this.#options.auth.signIn.take()) return back("rate_limited");
    const code = url.searchParams.get("code") ?? "";
    const result = await this.#options.auth.redeem(
      code,
      req.headers["user-agent"] ?? "unknown browser",
    );
    if (!result.ok) return back(result.reason);
    res.writeHead(303, {
      location: "/",
      "cache-control": "no-store",
      "set-cookie": this.#callers.cookieFor(
        req,
        result.session,
        result.expiresAt,
      ),
    });
    res.end();
    this.#options.log.info(`signed in browser session ${result.id}`);
  }

  /** What only a program that can read the owner token may ask; false when it was refused. */
  fromOwner(req: IncomingMessage, res: ServerResponse): boolean {
    // Such a program runs on this computer.
    if (this.#callers.fromPhone(req)) {
      sendError(res, 403, "The owner token works only on this computer.");
      return false;
    }
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ")
      ? header.slice("Bearer ".length)
      : undefined;
    if (!this.#options.auth.isOwnerToken(token)) {
      if (this.#options.auth.signIn.take()) {
        sendError(res, 401, "The owner token is missing or wrong.");
      } else {
        sendError(res, 429, "Too many sign-in attempts.");
      }
      return false;
    }
    return true;
  }

  loginLink(url: URL, res: ServerResponse): void {
    const asked = url.searchParams.get("for");
    const kind = OWN_CLIENTS.find((one) => one === asked);
    if (asked !== null && kind === undefined) {
      sendError(res, 400, `There is no sign-in for ${asked}.`);
      return;
    }
    const { code, expiresAt } = this.#options.auth.issueCode(kind);
    const { page, lasting } = this.#options.address;
    sendJson(res, 200, {
      url: `${kind === undefined ? page : lasting}/login?code=${code}`,
      expiresAt,
    } satisfies LoginLink);
  }

  /** What a browser may ask without a sign-in: to be given one, and how that stands (safety/auth/asks.ts). */
  async askSignIn(
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
  ): Promise<void> {
    const seen = this.#options.auth.isAnyoneThere();
    if (path === "/api/sign-in-asks") {
      const asked = this.#options.auth.asking.take()
        ? this.#options.auth.asks.ask(
            req.headers["user-agent"] ?? "unknown browser",
          )
        : undefined;
      if (asked === undefined)
        return sendError(
          res,
          429,
          "Too many sign-ins are being asked for. Try again in a few minutes.",
        );
      const { secret, code, expiresAt } = asked;
      return sendJson(res, 200, {
        ...{ secret, code, expiresAt, seen },
      } satisfies AskedSignIn);
    }
    const { secret } = parse(ClaimSignIn, await readJson(req, 1024));
    const state = this.#options.auth.asks.claim(secret);
    const answer: ClaimedSignIn =
      state === "allowed"
        ? { state, login: this.#options.auth.issueCode(undefined, true).code }
        : state === "waiting"
          ? { state, seen }
          : { state };
    sendJson(res, 200, answer);
  }
}
