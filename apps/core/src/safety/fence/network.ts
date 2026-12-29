// The network of a project's sandbox that is off or limited to named sites. What runs there has a network of its own
// with nothing in it but itself, so a program that takes no notice of the limit reaches nothing. One way leads out: a
// proxy in Core, which passes on only what goes to a named site. The project's commands share that network, so one can
// use a server another started, and Core offers those servers on this computer under the same port.
//
// See docs/develop/safety.md for what it stops and what it does not.
import { type ChildProcess, spawn } from "node:child_process";
import { lookup } from "node:dns";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createProxy, request } from "node:http";
import {
  connect,
  createServer,
  type LookupFunction,
  type Server,
  type Socket,
} from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import { LITTLE_MEMORY } from "../../base/shared/little-memory.ts";
import { fenced, fenceState } from "./fence.ts";
import {
  joins,
  onRefused,
  PROXY_PORT,
  refusedSites,
  sandboxOf,
} from "./sandbox.ts";

const INSIDE = fileURLToPath(new URL("net-inside.mjs", import.meta.url));
const LOOK_MS = 1500;
const START_MS = 10_000;
const AGAIN_MS = 1000;

/** Whether a site is one of those named: itself, or with `*.` in front any below it. */
export function named(sites: readonly string[], host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  return sites.some((site) =>
    site.startsWith("*.") ? name.endsWith(site.slice(1)) : name === site,
  );
}

/** Whether Core may ask `host` for something on behalf of work in `folder`; undefined when it may, or why not. */
export function barred(
  folder: string | undefined,
  host: string,
): string | undefined {
  const sites = sandboxOf(folder)?.sites;
  return sites === undefined || named(sites, host)
    ? undefined
    : `${host} is out of reach: the network of this project is ${sites.length === 0 ? "off" : `limited to ${sites.join(", ")}`}. Ask the person if you need it; do not look for a way round.`;
}

/** `fetch` for work in `folder`: each step of the way, also where an answer leads on to, is held to the project's sites. */
export const fetchFor =
  (folder: string | undefined): typeof globalThis.fetch =>
  async (input, init = {}) => {
    let at = new URL(input instanceof Request ? input.url : input);
    let options: RequestInit = { ...init, redirect: "manual" };
    for (let steps = 0; steps < 20; steps++) {
      const why = barred(folder, at.hostname);
      if (why !== undefined) throw new Error(why);
      const response = await fetch(at, options);
      const next = response.headers.get("location");
      if (response.status < 300 || response.status > 399 || next === null)
        return response;
      await response.body?.cancel();
      const to = new URL(next, at);
      const headers = new Headers(options.headers);
      // What is for one site is not for the next.
      if (to.origin !== at.origin)
        for (const name of ["authorization", "cookie"]) headers.delete(name);
      options = { ...options, headers };
      if (response.status < 307 && (options.method ?? "GET") !== "GET") {
        headers.delete("content-type");
        const { body: _sent, ...rest } = options;
        options = { ...rest, method: "GET" };
      }
      at = to;
    }
    throw new Error("it leads on and on");
  };

/** This computer itself: a name someone else gives out must not lead there. */
const LOOPS =
  /^(127\.|0\.|169\.254\.|::1$|::$|fe80:|::ffff:(127|0|169\.254)\.)/i;

/** Looks a name up for the proxy, leaving out what leads to this computer unless the name is its own. */
const look: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (error, found) => {
    const free = (found ?? []).filter(
      ({ address }) => host === "localhost" || !LOOPS.test(address),
    );
    if (error === null && free.length === 0)
      error = new Error(`${host} leads to this computer.`);
    if (options.all) return done(error, free);
    done(error, free[0]?.address ?? "", free[0]?.family ?? 4);
  });
};

class Net {
  sites: readonly string[];
  readonly #folder = mkdtempSync(
    join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), "ws-net-"),
  );
  readonly #scratch: string;
  readonly #proxy = createProxy();
  readonly #links = new Set<Duplex>();
  readonly #offered = new Map<number, Server>();
  #child: ChildProcess | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #closed = false;

  constructor(scratch: string, sites: readonly string[]) {
    this.#scratch = scratch;
    this.sites = sites;
    this.#proxy.on("connect", (ask, socket, head) => {
      const { hostname, port } = URL.parse(`http://${ask.url}`) ?? {};
      this.#tunnel(hostname ?? "", Number(port || 80), socket, head);
    });
    this.#proxy.on("request", (ask, reply) => {
      const url = URL.parse(ask.url ?? "");
      const no = (code: number, why: string) => {
        reply.writeHead(code, { "content-type": "text/plain" });
        reply.end(`${why}\n`);
      };
      if (url === null) return no(400, "Give a whole address.");
      const why = this.#refuse(url.hostname);
      if (why !== undefined) return no(403, why);
      const on = request(
        {
          host: bare(url.hostname),
          lookup: look,
          port: url.port || 80,
          method: ask.method,
          path: url.pathname + url.search,
          headers: { ...ask.headers, host: url.host },
        },
        (from) => {
          reply.writeHead(from.statusCode ?? 502, from.headers);
          from.pipe(reply);
        },
      );
      on.on("error", (error) => {
        if (reply.headersSent) reply.destroy();
        else no(502, error.message);
      });
      ask.pipe(on);
    });
  }

  /** Why a site is refused, which is also kept for the agent to be told. */
  #refuse(host: string): string | undefined {
    if (named(this.sites, host)) return undefined;
    refusedSites.push({ scratch: this.#scratch, host, at: Date.now() });
    onRefused.get(this.#scratch)?.(host);
    if (refusedSites.length > 200) refusedSites.splice(0, 100);
    return `${host} is not a site this may reach.`;
  }

  #tunnel(host: string, port: number, socket: Duplex, head: Buffer): void {
    socket.on("error", () => socket.destroy());
    const no = (code: string, why: string) =>
      socket.end(
        `HTTP/1.1 ${code}\r\ncontent-type: text/plain\r\ncontent-length: ${Buffer.byteLength(why)}\r\nconnection: close\r\n\r\n${why}`,
      );
    const why = this.#refuse(host);
    if (why !== undefined) return void no("403 Forbidden", why);
    const to = connect({ host: bare(host), port, lookup: look });
    const failed = (error: Error) => no("502 Bad Gateway", error.message);
    to.once("error", failed);
    to.once("connect", () => {
      to.off("error", failed);
      this.#link(to, socket);
      socket.write("HTTP/1.1 200 Connection established\r\n\r\n");
      if (head.length > 0) to.write(head);
      to.pipe(socket).pipe(to);
    });
  }

  #link(one: Duplex, two: Duplex): void {
    for (const [from, to] of [
      [one, two],
      [two, one],
    ] as const) {
      this.#links.add(from);
      from.on("error", () => to.destroy());
      from.on("close", () => {
        this.#links.delete(from);
        to.destroy();
      });
    }
  }

  /** Ends what is open, so that a site just taken off the list is out of reach at once. */
  drop(): void {
    for (const link of this.#links) link.destroy();
  }

  async open(): Promise<void> {
    const proxy = join(this.#folder, "proxy");
    if (!this.#proxy.listening)
      await new Promise<void>((done, fail) => {
        this.#proxy.once("error", fail).listen(proxy, done);
      });
    const inward = join(this.#folder, "in");
    rmSync(inward, { force: true });
    const [program, args] = fenced(process.execPath, [
      ...LITTLE_MEMORY,
      INSIDE,
      proxy,
      inward,
      String(PROXY_PORT),
    ]);
    args.splice(
      args.indexOf("--"),
      0,
      ...["--bind", this.#folder, this.#folder],
      ...["--unshare-net", "--info-fd", "3"],
    );
    const child = spawn(program, args, {
      stdio: ["ignore", "pipe", "pipe", "pipe"],
    });
    this.#child = child;
    let said = "";
    child.stderr?.on("data", (data) => {
      said = `${said}${data}`.slice(-2000);
    });
    const limit = setTimeout(() => child.kill("SIGKILL"), START_MS);
    child.once("exit", () => {
      if (this.#child !== child) return;
      joins.delete(this.#scratch);
      clearInterval(this.#timer);
      this.#offer(new Set());
      if (!this.#closed)
        setTimeout(() => {
          if (!this.#closed) this.open().catch(() => {});
        }, AGAIN_MS).unref();
    });
    try {
      await new Promise<void>((done, fail) => {
        child.once("error", fail);
        child.once("exit", () =>
          fail(new Error(`The network could not be closed off: ${said}`)),
        );
        let info = "";
        let ready = false;
        let pid: number | undefined;
        const both = () => {
          if (!ready || pid === undefined) return;
          joins.set(this.#scratch, pid);
          this.#watch(pid, inward);
          done();
        };
        child.stdio[3]?.on("data", (data) => {
          info += data;
          pid ??= Number(/"child-pid": (\d+)/.exec(info)?.[1]) || undefined;
          both();
        });
        child.stdout?.once("data", () => {
          ready = true;
          both();
        });
      });
    } finally {
      clearTimeout(limit);
    }
    // It does not keep Core from ending, and ends with it.
    child.unref();
    for (const stream of child.stdio) (stream as Socket | null)?.unref?.();
  }

  /** Keeps the servers that listen in there offered out here. */
  #watch(pid: number, inward: string): void {
    clearInterval(this.#timer);
    this.#timer = setInterval(() => {
      try {
        const lines = ["tcp", "tcp6"].flatMap((name) =>
          readFileSync(`/proc/${pid}/net/${name}`, "utf8").split("\n"),
        );
        const ports = lines.flatMap((line) => {
          const [, port] =
            /^\s*\d+: [0-9A-F]+:([0-9A-F]{4}) \S+ 0A /.exec(line) ?? [];
          return port === undefined ? [] : [Number.parseInt(port, 16)];
        });
        this.#offer(
          new Set(ports.filter((port) => port !== PROXY_PORT && port > 1023)),
          inward,
        );
      } catch {
        // It is ending.
      }
    }, LOOK_MS);
    this.#timer.unref();
  }

  #offer(ports: ReadonlySet<number>, inward = ""): void {
    for (const [port, server] of this.#offered)
      if (!ports.has(port)) {
        server.close();
        this.#offered.delete(port);
      }
    for (const port of ports) {
      if (this.#offered.has(port)) continue;
      const server = createServer((socket) => {
        const to = connect(inward);
        const say = Buffer.alloc(2);
        say.writeUInt16BE(port);
        to.write(say);
        this.#link(socket, to);
        socket.pipe(to).pipe(socket);
      });
      this.#offered.set(port, server);
      // Taken by another program: it stays reachable in there only, and is tried again.
      server.on("error", () => this.#offered.delete(port));
      server.listen(port, "127.0.0.1").unref();
    }
  }

  close(): void {
    this.#closed = true;
    this.#child?.kill("SIGKILL");
    this.#proxy.close();
    this.drop();
    this.#offer(new Set());
    rmSync(this.#folder, { recursive: true, force: true });
  }
}

const bare = (host: string) => host.replace(/^\[(.*)\]$/, "$1");
const nets = new Map<string, Net>();

/** Makes the closed-off network for a sandbox whose own folder is `scratch`, or changes the sites it may reach. */
export async function limitNetwork(
  scratch: string,
  sites: readonly string[] | undefined,
): Promise<void> {
  const known = nets.get(scratch);
  if (sites === undefined || !fenceState().on) {
    known?.close();
    nets.delete(scratch);
    joins.delete(scratch);
    return;
  }
  if (known !== undefined) {
    known.sites = sites;
    known.drop();
    return;
  }
  const net = new Net(scratch, sites);
  nets.set(scratch, net);
  try {
    await net.open();
  } catch (error) {
    net.close();
    nets.delete(scratch);
    throw error;
  }
}
