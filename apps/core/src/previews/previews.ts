// The previews of changes to Workstation's page, on the owner's own conversations: page.ts builds one, and
// http/preview-site.ts says what it may do. Each ends by itself when nobody uses it, and leaves nothing behind. A change
// to Core is tried in Workstation Dev instead (dev/).
import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import type { Preview } from "@workstation/protocol";
import type { Auth, SessionInfo } from "../auth/auth.ts";
import { realSync, refuseGuarded } from "../fence/guard.ts";
import type { Logger } from "../logging/logger.ts";
import { messageOf, RequestError } from "../shared/errors.ts";
import { UNUSED_MS, Use } from "../shared/use.ts";
import { DEVELOPMENT } from "../storage/app.ts";
import type { Home } from "../storage/home.ts";
import { existingDevWorktree, git } from "../worktrees/checkouts.ts";
import { buildPage, isSource } from "./page.ts";

const LOOK_MS = 60_000;
const MOST = 4;

type Kept = Preview & { use: Use; making?: AbortController };

type Options = {
  home: Home;
  auth: Auth;
  /** Core's own port. */
  port: () => string;
  log: Logger;
  unusedMs?: number;
};

export class Previews {
  readonly #kept = new Map<string, Kept>();
  readonly #options: Options;
  #timer: NodeJS.Timeout | undefined;
  /** Cuts the live lines of sign-ins that ended. */
  cut: (sessions: readonly string[]) => void = () => {};

  constructor(options: Options) {
    this.#options = options;
  }

  /** Clears what an earlier Core left. */
  async open(): Promise<void> {
    await rm(this.#pages, { recursive: true, force: true });
    this.#timer = setInterval(
      () => void this.#look(),
      Math.min(LOOK_MS, (this.#options.unusedMs ?? UNUSED_MS) / 2),
    );
    this.#timer.unref();
  }

  get port(): string {
    return this.#options.port();
  }

  list(): Preview[] {
    return [...this.#kept.values()].map(
      ({ use: _use, making: _making, ...shown }) => shown,
    );
  }

  /** The folders of source a preview can be made from: where Workstation is developed, and its dev worktree. */
  async folders(): Promise<string[]> {
    const dev = await existingDevWorktree(DEVELOPMENT);
    return [...(dev === undefined ? [] : [dev.path]), DEVELOPMENT]
      .map((path) => resolve(path))
      .filter(isSource);
  }

  /** Begins one, or makes it again. */
  async start(folder: string): Promise<Preview> {
    const source = realSync(folder);
    refuseGuarded(source);
    if (!isSource(source))
      throw new RequestError(
        400,
        `${folder} does not hold Workstation's source.`,
      );
    const before = [...this.#kept.values()].find(
      (one) => one.folder === source,
    );
    if (before === undefined && this.#kept.size >= MOST)
      throw new RequestError(409, "Four previews are open. Stop one first.");
    before?.making?.abort();
    const branch = await git(source, [
      "rev-parse",
      "--abbrev-ref",
      "HEAD",
    ]).catch(() => undefined);
    const making = new AbortController();
    const kept: Kept = {
      id: before?.id ?? `p${randomBytes(6).toString("hex")}`,
      folder: source,
      ...(branch === undefined ? {} : { branch }),
      state: "making",
      startedAt: Date.now(),
      use: new Use(),
      making,
    };
    this.#kept.set(kept.id, kept);
    void this.#make(kept, making.signal);
    return this.get(kept.id);
  }

  async #make(kept: Kept, signal: AbortSignal): Promise<void> {
    const { home, log } = this.#options;
    try {
      await buildPage(
        kept.folder,
        join(home.root, `preview-build-${kept.id}`),
        this.#pageOf(kept.id),
        signal,
      );
      kept.state = "ready";
      log.info(`preview ${kept.id} is ready`);
    } catch (error) {
      if (signal.aborted) return;
      kept.state = "failed";
      kept.problem = messageOf(error);
      log.warn(`preview ${kept.id} failed`, { error });
    } finally {
      delete kept.making;
      kept.use = new Use();
    }
  }

  get(id: string): Preview {
    const found = this.list().find((one) => one.id === id);
    if (found === undefined)
      throw new RequestError(404, "This preview has ended.");
    return found;
  }

  /** Waits until it is made. */
  async made(id: string, signal?: AbortSignal): Promise<Preview> {
    for (;;) {
      const now = this.get(id);
      if (now.state !== "making") return now;
      signal?.throwIfAborted();
      await new Promise((done) => setTimeout(done, 300));
    }
  }

  /** A link that opens it once, for who is signed in with `session`. */
  async link(id: string, session: SessionInfo): Promise<string> {
    if (this.get(id).state !== "ready")
      throw new RequestError(409, "The preview is not ready.");
    const { auth } = this.#options;
    // The command signs out right after, and what it opens is a browser's.
    const { code } = auth.issueCode(
      session.kind === "command" ? undefined : session.kind,
      { id, by: session.kind === "command" ? "" : session.id },
    );
    return `http://${id}.localhost:${this.port}/?code=${code}`;
  }

  /** The files of a page that is asked for now, and what the mark calls it. */
  shown(
    id: string,
    res: ServerResponse,
  ): { files: string; name: string } | undefined {
    const kept = this.#kept.get(id);
    if (kept === undefined) return undefined;
    kept.use.asked(res);
    return {
      files: this.#pageOf(id),
      name: `${kept.branch ?? "a change"}, on your own conversations`,
    };
  }

  async stop(id: string): Promise<void> {
    const kept = this.#kept.get(id);
    if (kept === undefined) return;
    kept.making?.abort();
    this.#kept.delete(id);
    this.cut(await this.#options.auth.endPreview(id));
    await rm(this.#pageOf(id), { recursive: true, force: true });
    this.#options.log.info(`preview ${id} ended`);
  }

  async close(): Promise<void> {
    clearInterval(this.#timer);
    for (const id of this.#kept.keys()) await this.stop(id);
  }

  async #look(): Promise<void> {
    const { unusedMs = UNUSED_MS } = this.#options;
    for (const { id, state, use } of this.#kept.values())
      if (state !== "making" && use.unused(unusedMs)) await this.stop(id);
  }

  get #pages(): string {
    return join(this.#options.home.core, "previews");
  }

  #pageOf(id: string): string {
    return join(this.#pages, id);
  }
}
