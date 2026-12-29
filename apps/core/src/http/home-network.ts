// Core on the owner's home network: a second address, encrypted, and there only while the owner has it on
// (base/storage/home-network.ts). Others may be on that network too, so what comes from anywhere but a private address
// is dropped before a word is read, and a request has to name one of this computer's own addresses there, which keeps a
// web page elsewhere from being led to it (DNS rebinding).

import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { isPrivateAddress } from "@workstation/protocol/connect-link";
import type { Logger } from "../base/logging/logger.ts";
import { messageOf } from "../base/shared/errors.ts";
import { homeNetworkIsOn } from "../base/storage/home-network.ts";
import { homeAddresses } from "../computer/machine/home-addresses.ts";
import { homeCertificate } from "../safety/auth/certificate.ts";
import { serveSockets } from "./web-socket.ts";

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/** So many connections one device holds at most, so that none takes all there are. */
const MOST_EACH = 64;
const MOST = 512;

export type HomeNetworkOptions = {
  machineHome: string;
  port: number;
  log: Logger;
  /** This computer's addresses there. */
  addresses?: () => string[];
};

/** Whether a request came in by the home network: nothing else of Core's is encrypted. */
export const byHomeNetwork = (req: IncomingMessage): boolean =>
  req.socket instanceof TLSSocket;

/** Whether a connection is from a device on this computer's own home network, or from this computer. */
export const isFromHome = (
  {
    localAddress = "",
    remoteAddress = "",
  }: {
    localAddress?: string | undefined;
    remoteAddress?: string | undefined;
  },
  own: readonly string[],
): boolean =>
  own.includes(localAddress) &&
  (isPrivateAddress(remoteAddress) || own.includes(remoteAddress));

export class HomeNetwork {
  readonly #options: HomeNetworkOptions;
  readonly #addresses: () => string[];
  #handler: Handler | undefined;
  #open:
    | { server: Server; closeSockets: () => void; port: number; pin: string }
    | undefined;
  #turning: Promise<void> = Promise.resolve();
  readonly #watchers = new Set<() => void>();
  /** Why it does not answer though it is on. */
  problem: string | undefined;

  constructor(options: HomeNetworkOptions) {
    this.#options = options;
    this.#addresses = options.addresses ?? homeAddresses;
  }

  /** Each as `address:port`; none while it is off. */
  get hosts(): string[] {
    const port = this.#open?.port;
    return port === undefined
      ? []
      : this.#addresses().map((address) => `${address}:${port}`);
  }

  get origins(): string[] {
    return this.hosts.map((host) => `https://${host}`);
  }

  get pin(): string | undefined {
    return this.#open?.pin;
  }

  get port(): number {
    return this.#open?.port ?? this.#options.port;
  }

  /** Runs `then` whenever it opened or closed. */
  watch(then: () => void): void {
    this.#watchers.add(then);
  }

  async start(handler: Handler): Promise<void> {
    this.#handler = handler;
    await this.turn();
  }

  /** Opens or closes it, as the switch says now. A switch that is turned twice in a row ends as it was turned last. */
  turn(): Promise<void> {
    this.#turning = this.#turning.then(async () => {
      const on = homeNetworkIsOn(this.#options.machineHome);
      if (on === (this.#open !== undefined)) return;
      this.problem = undefined;
      try {
        await (on ? this.#listen() : this.#close());
      } catch (error) {
        this.problem = messageOf(error);
        this.#options.log.warn("could not open Core to the home network", {
          error,
        });
      }
      for (const then of this.#watchers) then();
    });
    return this.#turning;
  }

  /** Ends every open line: whoever may comes back. */
  endLines(): void {
    this.#open?.closeSockets();
    this.#open?.server.closeAllConnections();
  }

  async close(): Promise<void> {
    await this.#turning;
    await this.#close();
  }

  async #listen(): Promise<void> {
    const handler = this.#handler;
    if (handler === undefined) throw new Error("Core does not listen yet.");
    const { key, cert, pin } = await homeCertificate(this.#options.machineHome);
    const server = createServer(
      { key, cert, minVersion: "TLSv1.2", handshakeTimeout: 10_000 },
      (req, res) => void handler(req, res),
    );
    server.maxConnections = MOST;
    const each = new Map<string, number>();
    const raw = new Set<Socket>();
    server.prependListener("connection", (socket: Socket) => {
      const from = socket.remoteAddress ?? "";
      const count = each.get(from) ?? 0;
      if (!isFromHome(socket, this.#addresses()) || count >= MOST_EACH)
        return socket.destroy();
      each.set(from, count + 1);
      raw.add(socket);
      socket.once("close", () => {
        raw.delete(socket);
        const left = (each.get(from) ?? 1) - 1;
        if (left > 0) each.set(from, left);
        else each.delete(from);
      });
    });
    const { closeAll } = serveSockets(server, handler);
    await new Promise<void>((resolve, reject) => {
      server.once("error", (error: NodeJS.ErrnoException) =>
        reject(
          error.code === "EADDRINUSE"
            ? new Error(
                `Another program has port ${this.#options.port}. Stop it first.`,
              )
            : error,
        ),
      );
      // On every address, since they change with the network. What is not from home is dropped above.
      server.listen(this.#options.port, "0.0.0.0", resolve);
    });
    // One that breaks while it is made is no failure of Core's.
    server.on("error", (error) =>
      this.#options.log.warn("the home network's address failed", { error }),
    );
    this.#open = {
      server,
      pin,
      port: (server.address() as AddressInfo).port,
      closeSockets: () => {
        closeAll();
        for (const socket of raw) socket.destroy();
      },
    };
  }

  async #close(): Promise<void> {
    const open = this.#open;
    if (open === undefined) return;
    this.#open = undefined;
    const closed = new Promise<void>((resolve) =>
      open.server.close(() => resolve()),
    );
    open.closeSockets();
    open.server.closeAllConnections();
    await closed;
  }
}
