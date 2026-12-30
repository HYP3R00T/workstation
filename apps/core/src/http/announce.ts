// Says on the owner's home network that this computer is there, as printers do (mDNS), while Core answers there. A
// phone that is signed in finds its computer by the pin when the router gave it another address.
import type { Responder } from "@homebridge/ciao";
import type { HomeNetwork } from "./home-network.ts";

export class Announcement {
  readonly #home: HomeNetwork;
  readonly #name: string;
  #responder: Responder | undefined;
  #turning: Promise<void> = Promise.resolve();

  constructor(home: HomeNetwork, name: string) {
    this.#home = home;
    this.#name = name;
  }

  /** Says it, or stops, as the home network is open or not now. */
  turn(): Promise<void> {
    const turned = this.#turning.then(async () => {
      const { pin, port } = this.#home;
      if (pin === undefined) return this.#stop();
      if (this.#responder !== undefined) return;
      const { getResponder } = await import("@homebridge/ciao");
      const responder = getResponder({ disableIpv6: true });
      this.#responder = responder;
      const short = pin.replace(/[^a-z0-9]/gi, "").slice(0, 8);
      await responder
        .createService({
          name: `Workstation on ${this.#name}`.slice(0, 60),
          type: "workstation",
          port,
          // Its own name, so that it does not get in the way of the computer's.
          hostname: `workstation-${short.toLowerCase()}`,
          disabledIpv6: true,
          txt: { v: "1", pin },
        })
        .advertise();
    });
    this.#turning = turned.catch(() => {});
    return turned;
  }

  async #stop(): Promise<void> {
    const responder = this.#responder;
    this.#responder = undefined;
    await responder?.shutdown();
  }

  async close(): Promise<void> {
    await this.#turning;
    await this.#stop();
  }
}
