// Connecting the owner's other devices: the two ways in from outside this computer, the home network and Tailscale, and
// the one link that holds both for a phone. The page Connect a device and the command `workstation phone` both ask here.
import { hostname } from "node:os";
import type {
  ConnectAddresses,
  ConnectCode,
  ConnectSetUp,
  ConnectSetup,
  ConnectState,
  TailscaleNeed,
} from "@workstation/protocol";
import {
  CONNECT_SCHEME_DEV,
  connectLink,
} from "@workstation/protocol/connect-link";
import type { Logger } from "../base/logging/logger.ts";
import { given } from "../base/shared/given.ts";
import { inBackground } from "../base/shared/in-background.ts";
import {
  homeNetworkIsOn,
  keepHomeNetwork,
} from "../base/storage/home-network.ts";
import {
  keepPhoneAddress,
  phoneAddress,
} from "../base/storage/phone-address.ts";
import { webIsOn } from "../base/storage/web-switch.ts";
import { firewallCommand } from "../computer/machine/home-addresses.ts";
import {
  lookAtTailscale,
  type RunTailscale,
  shareByTailscale,
  unshareByTailscale,
} from "../computer/machine/tailscale.ts";
import type { Auth, CodeYes } from "../safety/auth/auth.ts";
import type { HomeNetwork } from "./home-network.ts";
import type { Address } from "./listen.ts";

/** The page says every half minute that it is open. This long after the last time it counts as closed. */
const OPEN_FOR_MS = 75_000;
/** The first certificate for the address takes Tailscale up to a minute. */
const FIRST_MS = 120_000;

export type ConnectOptions = {
  machineHome: string;
  auth: Auth;
  address: Pick<Address, "url" | "endLines">;
  home: HomeNetwork;
  tailscale: RunTailscale;
  log: Logger;
  /** Workstation Dev, whose phone app is another one. */
  dev?: boolean;
};

export class Connect {
  readonly #options: ConnectOptions;
  #openUntil = 0;
  readonly name = hostname().replace(/\.(local|lan|home)$/, "") || "Computer";

  constructor(options: ConnectOptions) {
    this.#options = options;
  }

  /** Whether the owner has the page to connect a device open. */
  isPageOpen(): boolean {
    return Date.now() < this.#openUntil;
  }

  setPageOpen(open: boolean): void {
    this.#openUntil = open ? Date.now() + OPEN_FOR_MS : 0;
  }

  get #port(): number {
    return Number(new URL(this.#options.address.url).port);
  }

  /** How it stands. `need` is what was missing when Tailscale was to be turned on. */
  async state(need?: TailscaleNeed): Promise<ConnectState> {
    const { machineHome, home, tailscale } = this.#options;
    const address = phoneAddress(machineHome);
    const on = homeNetworkIsOn(machineHome);
    return {
      name: this.name,
      web: webIsOn(machineHome),
      home: {
        on,
        addresses: on ? home.hosts : [],
        ...given({
          problem: on ? home.problem : undefined,
          firewall: firewallCommand(home.port),
        }),
      },
      away: given({
        address,
        need: need ?? (await this.#broken(address, tailscale)),
      }),
    };
  }

  /** Why the address leads nowhere now, though it is on. One that the owner made without Tailscale is theirs to look after. */
  async #broken(
    address: string | undefined,
    run: RunTailscale,
  ): Promise<TailscaleNeed | undefined> {
    if (address === undefined || !address.endsWith(".ts.net")) return undefined;
    const seen = await lookAtTailscale(this.#port, run);
    if ("need" in seen) return seen.need;
    return seen.found.ours && seen.found.address === address
      ? undefined
      : {
          what: "failed",
          text: "Tailscale does not lead to Workstation any more. Turn it off and on here.",
        };
  }

  /** Turns the home network on or off. What is open there ends once this is answered: it may be what asked. */
  async turnHome(on: boolean): Promise<void> {
    const { machineHome, home, log } = this.#options;
    keepHomeNetwork(machineHome, on);
    if (on) await home.turn();
    else
      setImmediate(() =>
        inBackground(home.turn(), log, "close the home network"),
      );
  }

  /** The same for Tailscale; gives what is missing. */
  async turnAway(on: boolean): Promise<TailscaleNeed | undefined> {
    const { machineHome, address, tailscale, log } = this.#options;
    if (!on) {
      const was = phoneAddress(machineHome);
      keepPhoneAddress(machineHome, undefined);
      if (was?.endsWith(".ts.net"))
        await unshareByTailscale(this.#port, tailscale);
      setImmediate(() => address.endLines());
      return undefined;
    }
    const shared = await shareByTailscale(this.#port, tailscale);
    if ("need" in shared) return shared.need;
    keepPhoneAddress(machineHome, shared.address);
    // Asked for once here, so that the phone does not have to wait for its certificate.
    inBackground(
      fetch(`${shared.address}/api/session`, {
        signal: AbortSignal.timeout(FIRST_MS),
      }),
      log,
      "reach this computer by Tailscale",
    );
    return undefined;
  }

  /** The link for a phone; undefined while there is no way in. */
  code(yes: CodeYes): ConnectCode | undefined {
    const { auth, dev } = this.#options;
    const { name, home, pin, away } = this.addresses();
    if (home.length === 0 && away === undefined) return undefined;
    const { code, expiresAt } = auth.issueCode("phone", yes);
    return {
      url: connectLink(
        { name, code, home, ...given({ pin, away }) },
        dev ? CONNECT_SCHEME_DEV : undefined,
      ),
      expiresAt,
    };
  }

  /** Where a device that is signed in finds this computer now. */
  addresses(): ConnectAddresses {
    const { machineHome, home } = this.#options;
    return {
      name: this.name,
      // A link holds so many.
      home: home.hosts.slice(0, 8),
      ...given({ pin: home.pin, away: phoneAddress(machineHome) }),
    };
  }

  /** What the command asks. A code it gets needs the owner's Allow in a window: a program can run the command too. */
  async setUp({ home, away, code }: ConnectSetup): Promise<ConnectSetUp> {
    if (home !== undefined) await this.turnHome(home);
    const need = away === undefined ? undefined : await this.turnAway(away);
    return {
      state: await this.state(need),
      ...given({ code: code === true ? this.code("needed") : undefined }),
    };
  }
}
