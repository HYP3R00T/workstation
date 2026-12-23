// Core listening on its ports, and the origins that go with them (shared/address.ts).
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { HOST, NAMES, originAt } from "../shared/address.ts";
import { serveSockets } from "./web-socket.ts";

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

export class Address {
  readonly #servers: { http: Server; closeSockets: () => void }[] = [];
  readonly #page: string | undefined;
  #ports: number[] = [];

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

  /** The addresses a request may name as its host and come from. */
  origins(): string[] {
    const own = this.#ports.flatMap((port) =>
      NAMES.map((name) => `http://${name}:${port}`),
    );
    return this.#page === undefined || own.includes(this.#page)
      ? own
      : [...own, this.#page];
  }

  /** Listens on every port given; 0 picks a free one. */
  async listen(ports: readonly number[], handler: Handler): Promise<void> {
    for (const port of ports) {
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
  }

  async close(): Promise<void> {
    await Promise.all(
      this.#servers.map(async ({ http, closeSockets }) => {
        closeSockets();
        http.closeAllConnections();
        await new Promise<void>((resolve) => http.close(() => resolve()));
      }),
    );
  }
}
