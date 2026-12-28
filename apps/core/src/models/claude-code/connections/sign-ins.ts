// The sign-ins to MCP servers that are under way. Claude Code gives the page and keeps the sign-in. For a server of its
// own it also waits for the owner to come back from there. A connector of the Claude account is signed in to on
// claude.ai alone, which tells nobody here, so the next list shows whether it was.
import { accessSync, constants } from "node:fs";
import type { Logger } from "../../../base/logging/logger.ts";
import { RequestError } from "../../../base/shared/errors.ts";
import { inBackground } from "../../../base/shared/in-background.ts";
import type { Probe } from "./probe.ts";

/** How long the owner has for a sign-in. */
const SIGN_IN_MS = 5 * 60_000;
const ACCOUNT_PAGE = "https://claude.ai/settings/connectors";
export const ACCOUNT = /^claude\.ai /;

/** An address in an error can hold a key. And what Claude Code says of a service that wants an app of one's own is no
 * help to the owner. */
export const plainly = (text: string | undefined): string | undefined =>
  text !== undefined && /dynamic client registration/i.test(text)
    ? "It only lets in apps that are registered with it, and Claude Code is not. Connect it with a client ID or an access token of your own."
    : text?.replace(/(https?:\/\/)[^\s"')]+/g, (url) => {
        try {
          return new URL(url).host;
        } catch {
          return "its address";
        }
      });

/** Whether Claude Code could keep a sign-in: it would send the owner through one for nothing. */
const canKeep = (folder: string): boolean => {
  try {
    accessSync(folder, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

export class SignIns {
  readonly #waiting = new Map<string, () => void>();
  /** Those of the account whose page was given. */
  readonly #onAccountPage = new Set<string>();
  readonly #done: () => Promise<void>;

  readonly #log: Logger;

  constructor(done: () => Promise<void>, log: Logger) {
    this.#done = done;
    this.#log = log;
  }

  /** The page to sign in on. `folder` is where Claude Code keeps sign-ins. The probe is this one's to end. */
  async start(
    name: string,
    probe: Probe,
    folder: string | undefined,
  ): Promise<{ url: string }> {
    this.#waiting.get(name)?.();
    const ofAccount = ACCOUNT.test(name);
    try {
      if (!ofAccount && folder !== undefined && !canKeep(folder))
        throw new RequestError(
          409,
          process.env.WORKSTATION_DEV === undefined
            ? "Claude Code could not keep the sign-in: its folder is read-only."
            : "Workstation Dev cannot change your Claude Code. Sign in from the installed Workstation, or use a Claude account added here, in Models & providers.",
        );
      const all = await probe.settled(name);
      if (!all.some((server) => server.name === name))
        throw new RequestError(404, `There is no connection ${name}.`);
      const { authUrl } = await probe
        .ask({ subtype: "mcp_authenticate", serverName: name })
        .catch((error: Error): Record<string, unknown> => {
          if (ofAccount) return {};
          throw new RequestError(502, plainly(error.message) ?? "It failed.");
        });
      const url =
        typeof authUrl === "string" && /^https?:\/\//.test(authUrl)
          ? authUrl
          : undefined;
      if (ofAccount) {
        this.#onAccountPage.add(name);
        probe.end();
        return { url: url ?? ACCOUNT_PAGE };
      }
      if (url === undefined)
        throw new RequestError(502, "It gave no page to sign in on.");
      this.#follow(name, probe);
      return { url };
    } catch (error) {
      probe.end();
      throw error;
    }
  }

  /** Whether one of the account is ready now that was not when its page was given. */
  arrived(ready: readonly string[]): boolean {
    return ready.filter((name) => this.#onAccountPage.delete(name)).length > 0;
  }

  /** Stays until the owner is back, or long enough. */
  #follow(name: string, probe: Probe): void {
    const until = Date.now() + SIGN_IN_MS;
    const stop = () => {
      clearInterval(timer);
      if (this.#waiting.get(name) === stop) this.#waiting.delete(name);
      probe.end();
    };
    const look = async () => {
      if (probe.gone || Date.now() > until) return stop();
      const all = await probe.servers().catch(() => []);
      if (!all.some((one) => one.name === name && one.status === "connected"))
        return;
      stop();
      await this.#done();
    };
    const timer = setInterval(
      () => inBackground(look(), this.#log, `see the sign-in to ${name}`),
      1000,
    );
    timer.unref();
    this.#waiting.set(name, stop);
  }

  close(): void {
    for (const stop of [...this.#waiting.values()]) stop();
  }
}
