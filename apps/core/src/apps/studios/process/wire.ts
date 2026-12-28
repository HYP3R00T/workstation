// What Core and a studio's process say to each other over the channel between them, as JSON: each side has handlers the
// other calls by name, and a call may be answered, fail, or be given up.

import type { StudioJobInfo } from "@workstation/protocol";
import type {
  StudioAnswer,
  StudioConversations,
  StudioFilm,
  StudioQuestion,
  StudioRequest,
  StudioTool,
} from "@workstation/studio-api";
import type { Turn } from "../../../models/media/engine.ts";

type SettingValue = string | number | boolean;

/** A tool as Core needs it: all but the code, which stays in the studio's process. */
export type StudioToolInfo = Omit<StudioTool, "run">;

/** Something it does now and then, by `ctx.every`. */
export type StudioRhythm = { name: string; every: number };

/** An engine without its code. */
export type EngineInfo = {
  id: string;
  name: string;
  hears?: { price?: number };
  speaks?: { price?: number; most?: number };
  films?: { stops: boolean };
};

/** A file on the channel. */
export type WireFile = { base64: string; type: string };
export type WireFilm = Omit<StudioFilm, "from"> & { from?: WireFile };

export type EngineCall = { engine: string } & (
  | { do: "hear"; sound: WireFile; language?: string }
  | { do: "speak"; text: string; voice?: string }
  | { do: "price"; film: WireFilm }
  | { do: "start"; film: WireFilm; key: string }
  | { do: "look" | "stop"; job: string }
);

/** The event the screens get when the studio's database or storage changed. */
export const DATA_CHANGED = "data";

/** What a tool said, and the step that takes back what it changed. */
export type ToolAnswer = {
  text: string;
  isError?: boolean;
  data?: unknown;
  step?: number;
};

/** What Core asks of a studio's process (runner.ts). */
export type StudioSide = {
  /** Loads the built Core part, without starting it. */
  load(about: {
    id: string;
    file: string;
    folder: string;
    dataFolder: string;
    project: { id: string; folders: string[] };
    settings: Record<string, SettingValue>;
  }): Promise<void>;
  /** Runs its `activate`; answers with the tools and engines it registered. */
  activate(): Promise<{
    tools: StudioToolInfo[];
    engines: EngineInfo[];
    rhythms: StudioRhythm[];
  }>;
  /** Does what it does now and then. */
  rhythm(name: string): Promise<void>;
  /** Whether it has nothing under way, and when it last changed something that can be undone. */
  rest(): { idle: boolean; changedAt: number };
  /** Has one of its engines do something. Files cross as base64. */
  engine(call: EngineCall, signal: AbortSignal): Promise<unknown>;
  /** Calls a route; undefined when it has none by that method and path. */
  route(
    request: Omit<StudioRequest, "params">,
  ): Promise<{ status: number; body: unknown } | undefined>;
  tool(
    call: { name: string; args: unknown; conversationId: number | undefined },
    signal: AbortSignal,
  ): Promise<ToolAnswer>;
  /** Answers another studio, `by` name. */
  offer(call: { name: string; args: unknown; by: string }): Promise<unknown>;
  /** The data of a studio it uses changed. */
  other(studio: string): void;
  /** Takes a step back, or does one again; undefined when there is none. */
  undo(which: {
    id?: number;
    redo?: boolean;
  }): Promise<{ label: string; step?: number } | undefined>;
  /** Its project's folders changed. */
  folders(folders: string[]): void;
  /** The person changed its settings. */
  settings(values: Record<string, SettingValue>): void;
  /** Stops one of its jobs; false when it is not under way. */
  stopJob(id: number): Promise<boolean>;
  ping(): void;
  /** Runs what it left with `onStop`. */
  stop(): Promise<void>;
};

/** What a studio's process asks of Core (process.ts). */
export type CoreSide = {
  event(event: { type: string; data: unknown }): void;
  /** Whether a job that has waited since then may start now, by the memory that is left (safety/fence/room.ts). */
  admits(since: number): boolean;
  /** How its jobs stand now, and the one that just ended. */
  jobs(now: { list: StudioJobInfo[]; ended?: StudioJobInfo }): void;
  log(line: { message: string; detail?: Record<string, unknown> }): void;
  /** An error nothing caught: the process ends after it. */
  crashed(error: { message: string; stack?: string }): void;
  open(input: {
    key: string;
    title?: string;
  }): ReturnType<StudioConversations["open"]>;
  send(input: {
    key: string;
    text: string;
    title?: string;
  }): ReturnType<StudioConversations["send"]>;
  list(): ReturnType<StudioConversations["list"]>;
  /** Asks another studio for what it offers. */
  use(call: { studio: string; offer: string; args: unknown }): Promise<unknown>;
  ask(input: {
    prompt: string;
    system?: string;
    maxTokens?: number;
  }): Promise<string>;
  decide(input: {
    about: string;
    questions: Record<string, StudioQuestion>;
  }): Promise<Record<string, StudioAnswer>>;
  /** Sound crosses as base64. */
  hear(input: { sound: string; type: string; language?: string }): Promise<{
    text: string;
    turns?: Turn[];
  }>;
  speak(input: {
    text: string;
    voice?: string;
  }): Promise<{ sound: string; type: string }>;
};

type Failure = { message: string; stack?: string };

export type Message =
  | { call: string; data?: unknown; id?: number }
  | { answer: number; value?: unknown; error?: Failure }
  | { giveUp: number };

// biome-ignore lint/suspicious/noExplicitAny: each side's handlers are typed where it is made
type Side = { [name: string]: (data: any, signal: AbortSignal) => unknown };
type Input<Handler> = Handler extends (data: infer Data, ...rest: never) => void
  ? unknown extends Data
    ? []
    : [data: Data]
  : [];

export function failureOf(error: unknown): Failure {
  return error instanceof Error
    ? {
        message: error.message,
        ...(error.stack === undefined ? {} : { stack: error.stack }),
      }
    : { message: String(error) };
}

export class Line<Theirs> {
  /** Whether calls of this side still wait for an answer. */
  get waits(): boolean {
    return this.#waiting.size > 0;
  }

  readonly #post: (message: Message) => void;
  readonly #mine: Side;
  #last = 0;
  readonly #waiting = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();
  readonly #running = new Map<number, AbortController>();
  #closed: Error | undefined;

  constructor(post: (message: Message) => void, mine: Side) {
    this.#post = post;
    this.#mine = mine;
  }

  /** Calls the other side's `name` and waits for its answer; `signal` gives the call up there. */
  ask<Name extends keyof Theirs & string>(
    name: Name,
    data: Input<Theirs[Name]>[0],
    signal?: AbortSignal,
  ): Promise<
    Theirs[Name] extends (...args: never) => infer Result
      ? Awaited<Result>
      : never
  > {
    if (this.#closed !== undefined) return Promise.reject(this.#closed);
    const id = ++this.#last;
    return new Promise((resolve, reject) => {
      const giveUp = () => this.#post({ giveUp: id });
      const settle = () => {
        this.#waiting.delete(id);
        signal?.removeEventListener("abort", giveUp);
      };
      this.#waiting.set(id, {
        resolve: (value) => {
          settle();
          resolve(value as never);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      });
      try {
        this.#post({ call: name, data, id });
      } catch (error) {
        settle();
        reject(error);
        return;
      }
      if (signal?.aborted === true) giveUp();
      else signal?.addEventListener("abort", giveUp, { once: true });
    });
  }

  /** Calls the other side's `name` without waiting for anything. */
  tell<Name extends keyof Theirs & string>(
    name: Name,
    data: Input<Theirs[Name]>[0],
  ): void {
    if (this.#closed === undefined) this.#post({ call: name, data });
  }

  /** Takes a message from the other side; anything else on the channel is ignored. */
  async take(message: unknown): Promise<void> {
    if (typeof message !== "object" || message === null) return;
    const it = message as Message;
    if ("answer" in it) {
      const waiting = this.#waiting.get(it.answer);
      if (it.error === undefined) return waiting?.resolve(it.value);
      const error = new Error(it.error.message);
      if (it.error.stack !== undefined) error.stack = it.error.stack;
      return waiting?.reject(error);
    }
    if ("giveUp" in it) return this.#running.get(it.giveUp)?.abort();
    if (!("call" in it)) return;
    const handler = this.#mine[it.call];
    if (handler === undefined) return;
    const { id } = it;
    if (id === undefined) {
      await handler(it.data, NEVER);
      return;
    }
    const running = new AbortController();
    this.#running.set(id, running);
    const answer = (message: Message) => {
      if (this.#closed === undefined) this.#post(message);
    };
    try {
      const value = await handler(it.data, running.signal);
      answer({ answer: id, value });
    } catch (error) {
      answer({ answer: id, error: failureOf(error) });
    } finally {
      this.#running.delete(id);
    }
  }

  /** The other side is gone: every call still waiting fails with `error`, and so does every later one. */
  close(error: Error): void {
    this.#closed = error;
    for (const waiting of [...this.#waiting.values()]) waiting.reject(error);
    for (const running of this.#running.values()) running.abort();
  }
}

const NEVER = new AbortController().signal;
