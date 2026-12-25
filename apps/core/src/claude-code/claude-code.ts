// The installed Claude Code as a model of Pi's: Durable asks it as it asks any provider, and it answers with text and
// with the steps it wants to take. It takes them itself, once Workstation's own machinery (switches, hooks, questions,
// records) has let each go. See docs/designs/claude-code.md.
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type Api,
  type AssistantMessageEventStream,
  createAssistantMessageEventStream,
  createProvider,
  type Model,
  type Context as ModelContext,
  type Provider,
  type SimpleStreamOptions,
} from "../engine/ai.ts";
import { pathFor } from "../engine/fenced-env.ts";
import type { Logger } from "../logging/logger.ts";
import { given } from "../shared/given.ts";
import { emptyAnswer, finish, follow, sayWhole } from "./answer.ts";
import { Door } from "./door.ts";
import { type Start, signatureOf } from "./launch.ts";
import { CLAUDE_CODE, claudeModels, effortOf, tellLimits } from "./models.ts";
import { inputFrom, shownAs } from "./names.ts";
import {
  CUT_OFF,
  cameTo,
  GO_ON,
  NOT_BEGUN,
  STARTED_AGAIN,
  TOOL_NAMES,
  UNKNOWN_END,
  written,
} from "./notes.ts";
import { answerOnce } from "./one-shot.ts";
import type { ClaudeProgram } from "./program.ts";
import { aboutFence, besideClaude, failedIn, readyStep } from "./reach.ts";
import {
  atLastAnswer,
  type Block,
  blocksOf,
  changedPart,
  handover,
  type Input,
  markOf,
  marks,
  meanwhile,
  newSince,
  type Request,
  readRequest,
  summaryFor,
  withdrawn,
} from "./request.ts";
import { beganAt, type Saved, SavedSessions } from "./saved.ts";
import { type Guard, Session } from "./session.ts";
import {
  neverRan,
  readTranscript,
  type StepResult,
  textIn,
} from "./transcript.ts";

/** How long a session without work keeps its process. */
const QUIET_MS = 10 * 60_000;
/** How long a process that Core left behind may take to finish its command. */
const LEFT_BEHIND_MS = 2 * 60 * 60_000;

/** What the conversations tell about themselves. Set once they are open. */
export type ClaudeOps = {
  /** Where a conversation works, and the owner's secrets for it. */
  place(conversation: number): {
    folder: string;
    secrets: Readonly<Record<string, string>>;
  };
  /** The owner's choice of when its older messages become a summary, for a model with this context window. */
  summaries(conversation: number, window: number): Start["summaries"];
  /** The tools a helper of this conversation may use, by Workstation's names. */
  helperTools(conversation: number): ReadonlySet<string>;
  /** The owner's hooks on a step one of Claude Code's own helpers takes: why it may not. */
  helperStep(
    conversation: number,
    tool: string,
    args: Record<string, unknown>,
  ): Promise<string | undefined>;
  mask(text: string): string;
  rare(tool: string): boolean;
};

type Options = {
  folder: string;
  program: ClaudeProgram;
  shorten: (command: string) => Promise<string | undefined>;
  log: Logger;
  quietMs?: number;
};

type Work = {
  key: string;
  conversation: number;
  request: Request;
  model: Model<Api>;
  options: SimpleStreamOptions | undefined;
  out: AssistantMessageEventStream;
};

const text = (value: string): Block => ({ type: "text", text: value });
export class ClaudeCode {
  readonly provider: Provider;
  readonly program: ClaudeProgram;
  ops: ClaudeOps | undefined;
  readonly #door: Door;
  readonly #saved: SavedSessions;
  readonly #options: Options;
  readonly #live = new Map<string, Session>();
  readonly #quiet = new Map<string, NodeJS.Timeout>();
  /** The session each conversation asked in last. */
  readonly #keys = new Map<number, string>();
  /** Core closes: what still runs is left alone. */
  #closing = false;

  private constructor(options: Options, door: Door) {
    this.#options = options;
    this.program = options.program;
    this.#door = door;
    this.#saved = new SavedSessions(options.folder);
    const stream = (
      model: Model<Api>,
      context: ModelContext,
      settings?: SimpleStreamOptions,
    ) => this.#stream(model, context, settings);
    this.provider = createProvider({
      id: CLAUDE_CODE,
      name: "Claude Code",
      // It has a sign-in of its own, which Workstation neither sees nor keeps.
      auth: {
        apiKey: {
          name: "Claude Code's own sign-in",
          resolve: async () => ({
            auth: { apiKey: "none" },
            source: "Claude Code",
          }),
        },
      },
      models: claudeModels(),
      api: { stream, streamSimple: stream },
    } as Parameters<typeof createProvider>[0]);
  }

  static async open(options: Options): Promise<ClaudeCode> {
    return new ClaudeCode(options, await Door.open());
  }

  // Answers.

  #stream(
    model: Model<Api>,
    context: ModelContext,
    options: SimpleStreamOptions | undefined,
  ): AssistantMessageEventStream {
    const out = createAssistantMessageEventStream();
    void this.#answer(model, context, options, out).catch((error: unknown) => {
      const stopped = options?.signal?.aborted === true;
      finish(
        out,
        emptyAnswer(model),
        stopped ? "aborted" : "error",
        error instanceof Error ? error.message : String(error),
      );
    });
    return out;
  }

  async #answer(
    model: Model<Api>,
    context: ModelContext,
    options: SimpleStreamOptions | undefined,
    out: AssistantMessageEventStream,
  ): Promise<void> {
    // extension.ts adds whose request it is; Core's own small questions have nobody's.
    const asked = (await options?.onPayload?.({ model: model.id }, model)) as
      | { conversation?: number }
      | undefined;
    const request = readRequest(context.messages);
    if (asked?.conversation === undefined || this.ops === undefined)
      return answerOnce(
        await this.#command(),
        this.program.env,
        model,
        request,
        options,
        out,
      );
    const { conversation } = asked;
    const key = (options?.sessionId ?? `conversation-${conversation}`).replace(
      /[^\w-]/g,
      "_",
    );
    this.#keys.set(conversation, key);
    await this.#goOn({ key, conversation, request, model, options, out });
  }

  async #command(): Promise<string> {
    const command = await this.program.ready();
    if (command === undefined)
      throw new Error(
        "Claude Code is not installed, or not where Workstation looks. Install it, run `claude` in a terminal and sign in, then try again.",
      );
    return command;
  }

  /** Gives a session what it was not given yet, and follows its answer. */
  async #goOn(work: Work): Promise<void> {
    const { key, request } = work;
    clearTimeout(this.#quiet.get(key));
    const live = this.#live.get(key);
    const saved = this.#saved.get(key);
    const fresh =
      saved === undefined ? undefined : newSince(saved, request.inputs);
    if (saved === undefined || fresh === undefined) {
      // It was never told of this conversation as it is now, such as after a message was taken back.
      await this.#leave(key);
      return this.#begin(work, saved);
    }
    const { before, waiting } = atLastAnswer(request.messages);
    const away = meanwhile(before, saved.inputs, CLAUDE_CODE);
    const news =
      away === undefined
        ? undefined
        : [text(away), ...waiting.flatMap(blocksOf)];
    if (live !== undefined && !live.dead) {
      const start = await this.#startOf(work, saved);
      if (live.inRound) {
        if (!live.offer(start)) {
          const untold = live.untold(start);
          await this.#leave(key);
          return this.#resume(work, saved, fresh, news, untold);
        }
        const said = await this.#duringRound(work, fresh);
        const update = this.#updateFor(saved, start.instructions);
        this.#follow(work, live, () =>
          live.goOn([update, said].filter(Boolean).join("\n\n")),
        );
        return;
      }
      if (live.signature === signatureOf(start))
        return this.#send(work, live, start, news ?? fresh.flatMap(blocksOf));
      await this.#leave(key);
    }
    await this.#resume(work, saved, fresh, news);
  }

  /** A session with nothing before it, told in short what this conversation came to so far. */
  async #begin(work: Work, before: Saved | undefined): Promise<void> {
    const { messages, inputs } = work.request;
    const saved = this.#saved.fresh(work.key);
    const summary = summaryFor(before?.summary, inputs);
    if (summary !== undefined) saved.summary = summary;
    const { before: said, waiting } = atLastAnswer(messages);
    const earlier = handover(said, summary);
    const start = await this.#startOf(work, saved);
    await this.#send(work, this.#open(work, saved, start), start, [
      ...(earlier === undefined ? [] : [text(earlier)]),
      ...waiting.flatMap(blocksOf),
    ]);
  }

  /** Goes on with a session that is saved, where Claude Code or Core ended since. */
  async #resume(
    work: Work,
    saved: Saved,
    fresh: Input[],
    news: Block[] | undefined,
    /** Set where Workstation started it again itself, for a tool: what it was still to be told. */
    again?: string,
  ): Promise<void> {
    await this.#ended(saved, work.options?.signal);
    const transcript = await readTranscript(saved.transcript);
    if (transcript === undefined) return this.#begin(work, saved);
    const cutOff = fresh.some(({ role }) => role === "toolResult");
    // Results it has already, and those it has not: a question answered after Core came back, for one.
    const untold = fresh.flatMap((input): Block[] => {
      if (input.role === "user") return blocksOf(input);
      const known = transcript.results.get(input.toolCallId);
      return known !== undefined && !neverRan(known)
        ? []
        : [text(cameTo(input.toolName, input.content)), ...pictures(input)];
    });
    if (cutOff && untold.length === 0 && transcript.answer !== undefined) {
      // It had finished before it ended: that is the answer, and asking again would only cost.
      const answer = emptyAnswer(work.model);
      this.#given(saved, work.request);
      sayWhole(work.out, answer, transcript.answer);
      return finish(work.out, answer, "stop");
    }
    const start = await this.#startOf(work, saved);
    const instructions = `${work.request.instructions}\n\n${TOOL_NAMES}`;
    start.anew = withdrawn(instructions, saved.told, saved.first);
    const written = fresh.some(({ role }) => role === "user");
    await this.#send(work, this.#open(work, saved, start), start, [
      ...(again !== undefined
        ? [STARTED_AGAIN, again].filter(Boolean).map(text)
        : cutOff
          ? [text(CUT_OFF)]
          : []),
      ...(news ?? untold),
      ...(cutOff && !written ? [text(GO_ON)] : []),
    ]);
  }

  async #startOf(work: Work, saved: Saved): Promise<Start> {
    const { model, options, request, conversation } = work;
    const { folder, secrets } = (this.ops as ClaudeOps).place(conversation);
    return {
      command: await this.#command(),
      env: { ...this.program.env, ...besideClaude(secrets) },
      cwd: folder,
      model: model.id,
      effort: effortOf(model, options),
      tools: request.tools,
      helpers: request.tools.some(({ name }) => name === "agent")
        ? (this.ops as ClaudeOps).helperTools(conversation)
        : new Set(),
      instructions: `${request.instructions}\n\n${TOOL_NAMES}`,
      anew: this.#live.get(saved.key)?.anew ?? false,
      summaries: (this.ops as ClaudeOps).summaries(
        conversation,
        model.contextWindow,
      ),
      ...(await this.program.own()),
    };
  }

  #open(work: Work, saved: Saved, start: Start): Session {
    const { conversation, key } = work;
    const ops = this.ops as ClaudeOps;
    const where = { folder: start.cwd, conversation };
    const guard: Guard = {
      prepare: (tool, input) =>
        readyStep(tool, input, where, {
          secrets: ops.place(conversation).secrets,
          shorten: this.#options.shorten,
        }),
      remark: (tool, input, said) =>
        aboutFence(tool, input, said, Date.now() - 1000, where),
      helperStep: async (tool, input) => {
        const as = shownAs(tool, input);
        return as === undefined
          ? undefined
          : ops.helperStep(conversation, as.name, as.args);
      },
      mask: (said) => ops.mask(said),
      rare: (name) => ops.rare(name),
    };
    if (saved.transcript === undefined || start.anew) {
      saved.first = marks(start.instructions);
      saved.told = saved.first;
    }
    const session = new Session(
      this.#door,
      this.#saved,
      saved,
      start,
      guard,
      this.#options.log,
    );
    this.#live.set(key, session);
    return session;
  }

  #updateFor(saved: Saved, instructions: string): string | undefined {
    const update = changedPart(instructions, saved.told);
    if (update !== undefined)
      saved.told = [...new Set([...saved.told, ...marks(instructions)])];
    return update;
  }

  async #send(
    work: Work,
    session: Session,
    start: Start,
    blocks: Block[],
  ): Promise<void> {
    const update = this.#updateFor(session.saved, start.instructions);
    const all = [...(update === undefined ? [] : [text(update)]), ...blocks];
    this.#follow(work, session, () =>
      session.tell(all.length === 0 ? [text(GO_ON)] : all),
    );
  }

  /** What to say at the end of a round: what the person wrote since. A picture cannot go along, so its file is named. */
  async #duringRound(work: Work, fresh: Input[]): Promise<string> {
    const said = [];
    for (const input of fresh) {
      if (input.role !== "user") continue;
      for (const block of blocksOf(input)) {
        if (block.type === "text") {
          said.push(block.text);
          continue;
        }
        const { folder } = (this.ops as ClaudeOps).place(work.conversation);
        const kind = block.source.media_type.split("/")[1] ?? "png";
        const name = join("/tmp", `picture-${randomUUID()}.${kind}`);
        const { at } = pathFor(name, {
          folder,
          conversation: work.conversation,
        });
        await writeFile(at, Buffer.from(block.source.data, "base64"), {
          mode: 0o600,
        });
        said.push(`[A picture they sent: read ${at}]`);
      }
    }
    return said.length === 0 ? "" : written(said.join("\n"));
  }

  #given(saved: Saved, { inputs }: Request): void {
    const last = inputs.at(-1);
    saved.inputs = inputs.length;
    if (last !== undefined) saved.last = markOf(last);
    this.#saved.write(saved);
  }

  #follow(work: Work, session: Session, say: () => void): void {
    const { key, model, options, out, request } = work;
    const { saved } = session;
    const signal = options?.signal;
    const before = { inputs: saved.inputs, last: saved.last };
    const following = follow(session, model, out, (reason) => {
      signal?.removeEventListener("abort", stop);
      if (reason === "stop" || reason === "length") this.#rest(key);
      else if (reason !== "toolUse" && !session.begun) {
        // It never got what it was told: the next try tells it again, in a new session where this one cannot go on.
        Object.assign(saved, before);
        if (reason === "error") {
          saved.transcript = undefined;
          saved.inputs = 0;
        }
        this.#saved.write(saved);
      }
    });
    const stop = () => {
      following.stop();
      if (!this.#closing) session.stop();
    };
    if (signal?.aborted === true) {
      stop();
      return;
    }
    signal?.addEventListener("abort", stop, { once: true });
    session.onLimits = (info) => void tellLimits(info, model, options);
    say();
    this.#given(saved, request);
  }

  /** Nothing to do for now: the process ends after a while, and the saved session waits. */
  #rest(key: string): void {
    const timer = setTimeout(
      () => void this.#leave(key),
      this.#options.quietMs ?? QUIET_MS,
    );
    timer.unref();
    this.#quiet.set(key, timer);
  }

  /** Ends a session's process, if it has one. */
  async #leave(key: string): Promise<void> {
    clearTimeout(this.#quiet.get(key));
    const live = this.#live.get(key);
    this.#live.delete(key);
    if (live === undefined || live.dead) return;
    if (live.inRound) live.stop();
    await live.end();
  }

  /** Waits for a process an earlier Core left to finish its command. */
  async #ended(
    { process: last }: Saved,
    signal?: AbortSignal | undefined,
  ): Promise<void> {
    if (last === undefined) return;
    const since = Date.now();
    while (beganAt(last.pid) === last.began) {
      signal?.throwIfAborted();
      if (Date.now() - since > LEFT_BEHIND_MS)
        throw new Error(
          `An earlier Claude Code of this conversation still runs (process ${last.pid}). End it, then try again.`,
        );
      await sleep(250, undefined, given({ signal }));
    }
  }

  /** The file Claude Code saves a conversation's session in, once it was asked something there. */
  transcriptOf(conversation: number): string | undefined {
    const key = this.#keys.get(conversation);
    return key === undefined ? undefined : this.#saved.get(key)?.transcript;
  }

  // Steps, for extension.ts.

  #sessionOf(id: string): Session | undefined {
    for (const session of this.#live.values())
      if (!session.dead && session.saved.calls[id] !== undefined)
        return session;
    return undefined;
  }

  /** Whether a call is one Claude Code made: `own` for one of Workstation's tools. */
  callOf(id: string): { own: boolean; started: boolean } | undefined {
    const call = this.#saved.byCall(id)?.calls[id];
    return call && { own: call.own, started: call.startedAt !== undefined };
  }

  isLive(id: string): boolean {
    return this.#sessionOf(id) !== undefined;
  }

  /** Lets Claude Code take a step with these arguments, and waits for what comes of it. */
  async run(
    id: string,
    args: Record<string, unknown>,
    watch: (line: string) => void,
    signal: AbortSignal | undefined,
  ): Promise<StepResult> {
    const session = this.#sessionOf(id);
    const call = session?.saved.calls[id];
    if (session === undefined || call === undefined)
      return { content: NOT_BEGUN, isError: true };
    let left = (_: Error) => {};
    const closed = new Promise<never>((_, reject) => {
      left = reject;
    });
    const stop = () => {
      if (this.#closing) left(new Error("Workstation closes."));
      else session.stop();
    };
    signal?.addEventListener("abort", stop, { once: true });
    try {
      const result = await Promise.race([
        session.run(id, inputFrom(call.tool, call.input, args), watch),
        closed,
      ]);
      return call.tool === "Bash" && failedIn(textIn(result.content))
        ? { ...result, isError: true }
        : result;
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  }

  /** Waits until Claude Code really makes a call it announced; gives what it says where it did not. */
  async arrival(id: string): Promise<StepResult | undefined> {
    return this.#sessionOf(id)?.arrival(id);
  }

  finish(
    id: string,
    content: ({ type: "text"; text: string } | PictureBlock)[],
    isError: boolean,
  ): void {
    this.#sessionOf(id)?.finish(id, { content, isError });
  }

  /** What Workstation's own hooks made of a step's result that Claude Code has read already. */
  remark(id: string, tool: string, now: string): void {
    const session = this.#sessionOf(id);
    const had = session?.resultOf(id);
    if (session === undefined || had === undefined) return;
    const before = textIn(had.content);
    if (now === before) return;
    session.remark(
      now.startsWith(before)
        ? now.slice(before.length).trim()
        : `Take this for the result of ${tool}:\n${now}`,
    );
  }

  /** What came of a step that was under way when Core stopped. */
  async cameOf(id: string): Promise<StepResult> {
    const saved = this.#saved.byCall(id);
    if (saved === undefined) return { content: UNKNOWN_END, isError: true };
    await this.#ended(saved);
    const transcript = await readTranscript(saved.transcript);
    const result = transcript?.results.get(id);
    if (result === undefined) return { content: UNKNOWN_END, isError: true };
    if (neverRan(result)) return { content: NOT_BEGUN, isError: true };
    return {
      content:
        typeof result.content === "string"
          ? (this.ops?.mask(result.content) ?? result.content)
          : result.content,
      isError: result.isError,
    };
  }

  /** Core closes: what waits ends, and what runs a command finishes that by itself. */
  async close(): Promise<void> {
    this.#closing = true;
    for (const timer of this.#quiet.values()) clearTimeout(timer);
    const all = [...this.#live.values()].filter(({ dead }) => !dead);
    this.#live.clear();
    await Promise.all(
      all.map((session) => (session.busy ? session.letGo() : session.end())),
    );
    this.#door.close();
  }
}

type PictureBlock = { type: "image"; data: string; mimeType: string };

const pictures = (input: Input): Block[] =>
  blocksOf(input).filter(({ type }) => type === "image");
