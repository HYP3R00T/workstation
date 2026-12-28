// Core listening on its ports, and the origins that go with them (base/shared/address.ts).
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { HOST, NAMES, originAt } from "../base/shared/address.ts";
import { serveSockets } from "./web-socket.ts";

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

type Listening = { http: Server; closeSockets: () => void };

export class Address {
  readonly #servers: Listening[] = [];
  #handler: Handler | undefined;
  #pagePort: number | undefined;
  readonly #page: string | undefined;
  #ports: number[] = [];
  #turning: Promise<void> = Promise.resolve();

  /** `page` is where the page is when it is not at Core's first port. */
  constructor(page?: string) {
    this.#page = page;
  }

  /** Core's own address. */
  get url(): string {
    return this.#ports[0] === undefined ? "" : originAt(this.#ports[0]);
  }

  /** The page's address: where login links lead. */
  get page(): string {
    return this.#page ?? this.url;
  }

  /** The page's address for what stays when the browser version is off: Core's own, when Core serves the page. */
  get lasting(): string {
    return this.#pagePort === undefined ? this.page : this.url;
  }

  /** The addresses a request may name as its host and come from. */
  origins(): string[] {
    const own = this.#ports.flatMap((port) =>
      NAMES.map((name) => `http://${name}:${port}`),
    );
    return this.#page === undefined || own.includes(this.#page)
      ? own
      : [...own, this.#page];
  }

  /** Listens on Core's own port; 0 picks a free one. */
  async listen(port: number, handler: Handler): Promise<void> {
    this.#handler = handler;
    await this.#open(port);
  }

  /** Opens or closes the page's own port, if it has one. Says why when it cannot open. */
  showPage(on: boolean, port = this.#pagePort): Promise<void> {
    this.#pagePort = port;
    // One after another: a switch that is turned twice in a row ends as it was turned last.
    const turned = this.#turning.then(async () => {
      if (!on) {
        this.#ports = this.#ports.slice(0, 1);
        await end(this.#servers.splice(1));
      } else if (port !== undefined && this.#servers.length === 1)
        await this.#open(port);
    });
    this.#turning = turned.catch(() => {});
    return turned;
  }

  /** Ends every open line: whoever may comes back. */
  endLines(): void {
    for (const { http, closeSockets } of this.#servers) {
      closeSockets();
      http.closeAllConnections();
    }
  }

  async #open(port: number): Promise<void> {
    const handler = this.#handler;
    if (handler === undefined) throw new Error("Core does not listen yet.");
    const http = createServer((req, res) => void handler(req, res));
    const { closeAll } = serveSockets(http, handler);
    await new Promise<void>((resolve, reject) => {
      http.once("error", (error: NodeJS.ErrnoException) =>
        reject(
          error.code === "EADDRINUSE"
            ? new Error(`Another program has port ${port}. Stop it first.`)
            : error,
        ),
      );
      http.listen(port, HOST, () => resolve());
    });
    this.#servers.push({ http, closeSockets: closeAll });
    this.#ports = [...this.#ports, (http.address() as AddressInfo).port];
  }

  async close(): Promise<void> {
    await end(this.#servers);
  }
}

const end = (servers: readonly Listening[]) =>
  Promise.all(
    servers.map(async ({ http, closeSockets }) => {
      closeSockets();
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    }),
  );
