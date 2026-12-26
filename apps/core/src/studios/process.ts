// A studio's process, from Core's side: starting it, calling into it, noticing that it ended or hangs, and ending it
// with every program it started. What runs inside it is runner.ts.

import { type ChildProcess, fork } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { fenced, fenceState } from "../fence/fence.ts";
import { held } from "../fence/hold.ts";
import { room } from "../fence/room.ts";
import type { Sandbox } from "../fence/sandbox.ts";
import { LITTLE_MEMORY } from "../shared/little-memory.ts";
import { type CoreSide, Line, type StudioSide } from "./wire.ts";

const RUNNER = fileURLToPath(new URL("./runner.ts", import.meta.url));

/** How long a studio may take to load and start: longer work belongs after `activate` returns. */
const START_MS = 60_000;
/** How long a studio may take over its `onStop` before it is ended anyway. */
const STOP_MS = 5_000;
/** How long a studio may go without answering Core at all. */
const STUCK_MS = 30_000;

/** The processor threads it may keep busy, with all it starts. */
const THREADS = 2;

/** How long it has to end by itself once it has closed its channel to Core. */
const CLOSING_MS = 500;

type StudioProcessOptions = {
  /** The studios it may use. */
  uses: readonly string[];
  about: Parameters<StudioSide["load"]>[0];
  /** What it is held to. */
  sandbox: Sandbox;
  env: Record<string, string>;
  core: Omit<CoreSide, "crashed">;
  /** What it prints. */
  print(line: string): void;
  stuckMs?: number | undefined;
  /** The memory it may use with all it starts, in bytes. */
  memory?: number | undefined;
};

export class StudioProcess {
  readonly #child: ChildProcess;
  readonly #line: Line<StudioSide>;
  readonly #about: StudioProcessOptions["about"];
  /** Why it ended, known before it has. */
  #why: Error | undefined;
  /** The last thing it printed as an error, which says more than an exit code. */
  #lastError = "";
  readonly startedAt = Date.now();
  /** Resolves once it has ended, with why. */
  readonly ended: Promise<Error>;

  readonly #uses: readonly string[];

  constructor({
    uses,
    about,
    sandbox,
    env,
    core,
    print,
    stuckMs = STUCK_MS,
    memory,
  }: StudioProcessOptions) {
    this.#about = about;
    this.#uses = uses;
    const inFence = fenceState().on;
    // Its own process group, so what it started ends with it.
    const [program, before] = held(
      fenced(
        process.execPath,
        ["--enable-source-maps", ...LITTLE_MEMORY],
        // A computer that cannot make one runs it as it is, which its yes says.
        { sandbox: inFence ? sandbox : undefined },
      ),
      { memory, threads: THREADS },
    );
    this.#child = fork(RUNNER, [], {
      cwd: about.dataFolder,
      env: inFence ? env : { ...env, WORKSTATION_ALONE: "1" },
      execPath: program,
      execArgv: before,
      detached: true,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    const child = this.#child;
    this.#line = new Line<StudioSide>((message) => child.send(message), {
      ...core,
      crashed: ({ message, stack }: Parameters<CoreSide["crashed"]>[0]) => {
        this.#why ??= Object.assign(new Error(message), { stack });
      },
    });
    child.on("message", (message) => void this.#line.take(message));
    if (child.stdout !== null)
      createInterface(child.stdout).on("line", (line) => print(line));
    if (child.stderr !== null)
      createInterface(child.stderr).on("line", (line) => {
        if (line.trim() !== "" && !this.#lastError.startsWith("FATAL ERROR"))
          this.#lastError = line.trim();
        print(line);
      });
    this.ended = this.#watchEnd(memory);
    this.#watchStuck(stuckMs);
  }

  async #watchEnd(memory: number | undefined): Promise<Error> {
    const child = this.#child;
    let ending = "";
    let closing: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((done) => {
      child.on("error", (error) => {
        // A failed send says so here too; the end itself is what counts then.
        if (child.pid !== undefined) return;
        this.#why ??= error;
        done();
      });
      // Its last messages are read before the channel closes, which may be after it has ended.
      child.once("disconnect", () => {
        if (child.exitCode !== null || child.signalCode !== null) done();
        // The fence round it ends a moment later and says how; one that only closed its channel is ended.
        else closing = setTimeout(() => this.kill(), CLOSING_MS);
      });
      child.once("exit", (code, signal) => {
        clearTimeout(closing);
        ending = signal === null ? `exit code ${code}` : `signal ${signal}`;
        // The fence round it gives a kill inside as a code.
        if (
          this.#why === undefined &&
          (signal === "SIGKILL" || code === 137) &&
          room.ranOut()
        )
          this.#why = new Error(
            memory === undefined
              ? "Linux ended it, because agents and studios had used all the memory they may use together."
              : `Linux ended it, because it reached its memory limit of ${Math.round(memory / 1024 ** 2)} MB, or all agents and studios together reached theirs. Both are in Preferences.`,
          );
        this.kill();
        if (!child.connected) done();
      });
    });
    const why =
      this.#why ??
      new Error(
        this.#lastError === ""
          ? `Its process ended with ${ending}.`
          : `${this.#lastError} (${ending})`,
      );
    this.#line.close(why);
    return why;
  }

  /** Ends it when it answers nothing for `stuckMs`. Counted in tries, so a computer that slept is not taken for that. */
  #watchStuck(stuckMs: number): void {
    let unanswered = 0;
    const timer = setInterval(() => {
      if (unanswered >= 3)
        return this.kill(
          `It answered nothing for ${Math.round(stuckMs / 1000)} seconds: something in it runs without a pause.`,
        );
      unanswered += 1;
      this.#line.ask("ping", undefined).then(
        () => {
          unanswered = 0;
        },
        () => {},
      );
    }, stuckMs / 3);
    timer.unref();
    void this.ended.then(() => clearInterval(timer));
  }

  /** Loads the studio's code, without starting it. */
  load(): Promise<void> {
    return this.#inTime(this.#line.ask("load", this.#about));
  }

  /** Starts it; gives the tools and engines it registered. */
  activate(): ReturnType<StudioSide["activate"]> {
    return this.#inTime(this.#line.ask("activate", undefined));
  }

  async #inTime<T>(work: Promise<T>): Promise<T> {
    const timer = setTimeout(
      () => this.kill(`It did not start within ${START_MS / 1000} seconds.`),
      START_MS,
    );
    try {
      return await work;
    } finally {
      clearTimeout(timer);
    }
  }

  readonly route = (request: Parameters<StudioSide["route"]>[0]) =>
    this.#line.ask("route", request);

  readonly tool = (
    call: Parameters<StudioSide["tool"]>[0],
    signal: AbortSignal | undefined,
  ) => this.#line.ask("tool", call, signal);

  readonly engine = (
    call: Parameters<StudioSide["engine"]>[0],
    signal: AbortSignal | undefined,
  ) => this.#line.ask("engine", call, signal);

  readonly offer = (call: Parameters<StudioSide["offer"]>[0]) =>
    this.#line.ask("offer", call);

  /** Tells it that the data of a studio it uses changed. */
  otherChanged(studio: string): void {
    if (this.uses(studio)) this.#line.tell("other", studio);
  }

  readonly undo = (which: Parameters<StudioSide["undo"]>[0]) =>
    this.#line.ask("undo", which);

  readonly rhythm = (name: string) => this.#line.ask("rhythm", name);

  readonly rest = () => this.#line.ask("rest", undefined);

  uses(studio: string): boolean {
    return this.#uses.includes(studio);
  }

  readonly stopJob = (id: number) => this.#line.ask("stopJob", id);

  get pid(): number | undefined {
    return this.#child.pid;
  }

  setFolders(folders: string[]): void {
    this.#line.tell("folders", folders);
  }

  setSettings(values: Parameters<StudioSide["settings"]>[0]): void {
    this.#line.tell("settings", values);
  }

  /** Lets it stop what it runs, then ends it. */
  async stop(): Promise<void> {
    const late = new AbortController();
    await Promise.race([
      this.#line.ask("stop", undefined).catch(() => {}),
      delay(STOP_MS, undefined, { signal: late.signal }).catch(() => {}),
    ]);
    late.abort();
    this.kill();
    await this.ended;
  }

  /** Ends it and everything it started, at once. */
  kill(why?: string): void {
    if (why !== undefined) this.#why ??= new Error(why);
    const { pid } = this.#child;
    if (pid === undefined) return;
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Nothing of it is left.
    }
  }
}
