// The previews of changes to Workstation, beside the one that runs: a changed page on the owner's own conversations
// (page.ts, and http/preview-site.ts for what it may do), or a second Workstation on a copy of the data (copy.ts). Each
// ends by itself when nobody uses it, and leaves nothing behind.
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
import {
  type CopyPlace,
  copyLink,
  dropCopy,
  runningCopy,
  startCopy,
  stopCopy,
} from "./copy.ts";
import { buildPage, isSource } from "./page.ts";

const LOOK_MS = 60_000;
const MOST = 4;

type Kept = Preview & { use: Use; making?: AbortController };

type Options = {
  home: Home;
  /** The owner's folder that this Core opened. */
  data: string;
  /** The projects' folders. */
  projects?: () => string[];
  auth: Auth;
  /** Core's own port. */
  port: () => string;
  log: Logger;
  unusedMs?: number;
};

/** The ones of a second Workstation keep one name each, as there is one of each. */
const COPIES = { mine: "mine", agents: "agents" } as const;

export class Previews {
  readonly #kept = new Map<string, Kept>();
  readonly #options: Options;
  #timer: NodeJS.Timeout | undefined;
  /** Cuts the live lines of sign-ins that ended. */
  cut: (sessions: readonly string[]) => void = () => {};

  constructor(options: Options) {
    this.#options = options;
  }

  /** Clears what an earlier Core left, and takes up a second Workstation that still runs. */
  async open(): Promise<void> {
    await rm(this.#pages, { recursive: true, force: true });
    for (const mine of [true, false]) {
      const place = this.#copy(mine);
      const running = runningCopy(place);
      if (running === undefined) await dropCopy(place, true);
      else
        this.#kept.set(mine ? COPIES.mine : COPIES.agents, {
          id: mine ? COPIES.mine : COPIES.agents,
          kind: "core",
          signedIn: mine,
          state: "ready",
          use: new Use(),
          ...running,
        });
    }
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

  /** Begins one, or makes it again. `mine`: the owner asked for it themself. */
  async start(
    folder: string,
    kind: Preview["kind"],
    mine: boolean,
  ): Promise<Preview> {
    const source = realSync(folder);
    refuseGuarded(source);
    if (!isSource(source))
      throw new RequestError(
        400,
        `${folder} does not hold Workstation's source.`,
      );
    const before = [...this.#kept.values()].find((one) =>
      kind === "core"
        ? one.kind === "core" && one.signedIn === mine
        : one.kind === "page" && one.folder === source,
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
      id:
        before?.id ??
        (kind === "page"
          ? `p${randomBytes(6).toString("hex")}`
          : mine
            ? COPIES.mine
            : COPIES.agents),
      kind,
      folder: source,
      ...(branch === undefined ? {} : { branch }),
      ...(kind === "core" ? { signedIn: mine } : {}),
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
      if (kept.kind === "core")
        await startCopy(
          this.#copy(kept.signedIn === true),
          kept.folder,
          this.#options.projects?.() ?? [],
        );
      else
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
    const { state, kind, signedIn } = this.get(id);
    if (state !== "ready")
      throw new RequestError(409, "The preview is not ready.");
    if (kind === "core") {
      const link = await copyLink(this.#copy(signedIn === true));
      if (link === undefined)
        throw new RequestError(502, "The preview does not answer.");
      return link;
    }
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
    if (kept?.kind !== "page") return undefined;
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
    if (kept.kind === "core")
      await stopCopy(this.#copy(kept.signedIn === true));
    else {
      this.cut(await this.#options.auth.endPreview(id));
      await rm(this.#pageOf(id), { recursive: true, force: true });
    }
    this.#options.log.info(`preview ${id} ended`);
  }

  /** Ends the pages. A second Workstation goes on until it is stopped or unused. */
  async close(): Promise<void> {
    clearInterval(this.#timer);
    for (const { id, kind } of this.#kept.values())
      if (kind === "page") await this.stop(id);
  }

  async #look(): Promise<void> {
    const { unusedMs = UNUSED_MS } = this.#options;
    for (const { id, kind, state, signedIn, use } of this.#kept.values()) {
      if (state === "making") continue;
      if (kind === "page" || state === "failed") {
        if (use.unused(unusedMs)) await this.stop(id);
      } else if (runningCopy(this.#copy(signedIn === true)) === undefined) {
        // It ended by itself, unused.
        this.#kept.delete(id);
        await dropCopy(this.#copy(signedIn === true));
      }
    }
  }

  get #pages(): string {
    return join(this.#options.home.core, "previews");
  }

  #pageOf(id: string): string {
    return join(this.#pages, id);
  }

  #copy(mine: boolean): CopyPlace {
    return { home: this.#options.home.root, data: this.#options.data, mine };
  }
}
