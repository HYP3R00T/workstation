import { setTimeout as sleep } from "node:timers/promises";
import type { HelperPage } from "@workstation/protocol";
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
import type { Logger } from "../logging/logger.ts";
import { given } from "../shared/given.ts";
import { emptyAnswer, finish, follow, sayWhole } from "./answer.ts";
import { ClaudeConnections } from "./connections.ts";
import { Door } from "./door.ts";
import { duringRound } from "./during-round.ts";
import { type ClaudeOps, guardFor } from "./guard.ts";
import { HelperViews } from "./helper-view.ts";
import { NO_AGENTS } from "./helpers.ts";
import { type Start, sameGround, signatureOf } from "./launch.ts";
import { CLAUDE_CODE, claudeModels, effortOf, tellLimits } from "./models.ts";
import { inputFrom } from "./names.ts";
import {
  CUT_OFF,
  cameTo,
  cutOffWith,
  GO_ON,
  NOT_BEGUN,
  STARTED_AGAIN,
  TOOLS_LATER,
  toolNames,
  UNKNOWN_END,
} from "./notes.ts";
import { answerOnce } from "./one-shot.ts";
import { hooksFor } from "./own-hooks.ts";
import { OwnSkills } from "./own-skills.ts";
import type { ClaudeProgram } from "./program.ts";
import { besideClaude, failedIn } from "./reach.ts";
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
import { Session } from "./session.ts";
import {
  neverRan,
  readTranscript,
  type StepResult,
  textIn,
} from "./transcript.ts";
import type { Behind } from "./under-way.ts";

/** How long a session without work keeps its process. */
const QUIET_MS = 10 * 60_000;
/** How long a process that Core left behind may take to finish its command. */
const LEFT_BEHIND_MS = 2 * 60 * 60_000;

type Options = {
  folder: string;
  /** A folder agents can read and not change, for the skills it is given. */
  shared: string;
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
  readonly connections: ClaudeConnections;
  ops: ClaudeOps | undefined;
  readonly #door: Door;
  readonly #saved: SavedSessions;
  readonly #skills: OwnSkills;
  readonly #views = new HelperViews();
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
    this.connections = new ClaudeConnections(options.program, options.folder);
    this.#door = door;
    this.#saved = new SavedSessions(options.folder);
    this.#skills = new OwnSkills(options.shared);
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
        this.program.used,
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
        const takes = live.offer(start);
        if (!takes && live.behind.length > 0) live.remark(TOOLS_LATER);
        else if (!takes) {
          const untold = live.untold(start);
          await this.#leave(key);
          return this.#resume(work, saved, fresh, news, untold);
        }
        const said = await duringRound(fresh, {
          folder: (this.ops as ClaudeOps).place(work.conversation).folder,
          conversation: work.conversation,
        });
        const update = this.#updateFor(saved, start.instructions);
        this.#follow(work, live, () =>
          live.goOn([update, said].filter(Boolean).join("\n\n")),
        );
        return;
      }
      // Starting it again would cut off what goes on behind the turn, so only what matters at once does that.
      const { behind } = live;
      const stays = behind.length > 0 && sameGround(live.start, start);
      if (stays) live.offer(start);
      if (stays || live.signature === signatureOf(start))
        return this.#send(work, live, start, news ?? fresh.flatMap(blocksOf));
      await this.#leave(key);
      return this.#resume(work, saved, fresh, news, undefined, behind);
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
    /** What was cut off with the last process. */
    behind: readonly Behind[] = [],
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
    const { instructions } = start;
    start.anew = withdrawn(instructions, saved.told, saved.first);
    const written = fresh.some(({ role }) => role === "user");
    await this.#send(work, this.#open(work, saved, start), start, [
      ...(again !== undefined
        ? [STARTED_AGAIN, again].filter(Boolean).map(text)
        : cutOff
          ? [text(CUT_OFF)]
          : []),
      ...(news ?? untold),
      ...(behind.length === 0 ? [] : [text(cutOffWith(behind))]),
      ...(cutOff && !written ? [text(GO_ON)] : []),
    ]);
  }

  async #startOf(work: Work, saved: Saved): Promise<Start> {
    const { model, options, request, conversation } = work;
    const ops = this.ops as ClaudeOps;
    const { folder, secrets } = ops.place(conversation);
    const threads = ops.handsOut(conversation);
    const helps =
      !threads && request.tools.some(({ name }) => name === "agent");
    return {
      command: await this.#command(),
      env: { ...this.program.env, ...besideClaude(secrets) },
      account: this.program.used,
      cwd: folder,
      model: model.id,
      effort: effortOf(model, options),
      tools: request.tools,
      helpers: helps ? ops.helperTools(conversation) : new Set(),
      threads,
      agents: helps ? await ops.agents(conversation) : NO_AGENTS,
      instructions: `${request.instructions}\n\n${toolNames(threads)}`,
      anew: this.#live.get(saved.key)?.start.anew ?? false,
      summaries: ops.summaries(conversation, model.contextWindow),
      skills: await this.#skills.folder(await ops.skills(conversation)),
      hooks: hooksFor(await this.program.hooks()),
      ...(await this.connections.brought(ops.brings(conversation))),
    };
  }

  #open(work: Work, saved: Saved, start: Start): Session {
    const { conversation, key } = work;
    saved.conversation = conversation;
    if (saved.transcript === undefined || start.anew) {
      saved.first = marks(start.instructions);
      saved.told = saved.first;
    }
    const session = new Session(
      this.#door,
      this.#saved,
      saved,
      start,
      guardFor(
        this.ops as ClaudeOps,
        conversation,
        start,
        this.#options.shorten,
      ),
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
    // Named before it follows, which can end at once with what was said while nobody listened.
    let following: ReturnType<typeof follow> | undefined;
    const stop = () => {
      following?.stop();
      if (!this.#closing) session.stop();
    };
    following = follow(session, model, out, (reason) => {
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
    if (signal?.aborted === true) {
      stop();
      return;
    }
    signal?.addEventListener("abort", stop, { once: true });
    session.onLimits = (info) =>
      void tellLimits(info, session.start.account, model, options);
    // Also before it says anything: whose limit it is that ends the answer.
    session.onLimits({});
    say();
    this.#given(saved, request);
  }

  /** A message came to a conversation, perhaps to join the work under way there. */
  makeWay(conversation: number): void {
    void this.#liveOf(conversation)?.makeWay();
  }

  /** What goes on behind a conversation's turn. */
  behind(conversation: number): Behind[] {
    const live = this.#liveOf(conversation);
    return live?.behind ?? [];
  }

  /** What a helper of a conversation did so far, by its own id or that of the step that started it. */
  async helper(
    conversation: number,
    id: string,
    whole: ReadonlySet<number>,
  ): Promise<HelperPage | undefined> {
    // After a restart it was asked nothing yet, but what it saved is known.
    const transcript =
      this.transcriptOf(conversation) ??
      this.#saved
        .all()
        .findLast(
          (saved) =>
            saved.conversation === conversation &&
            saved.transcript !== undefined,
        )?.transcript;
    if (transcript === undefined) return undefined;
    return this.#views.page(
      transcript,
      id,
      whole,
      (agent) => this.#liveOf(conversation)?.works(agent) === true,
      (text) => this.ops?.mask(text) ?? text,
    );
  }

  /** Ends one of those. False when it had ended already. */
  stopBehind(conversation: number, id: string): boolean {
    const live = this.#liveOf(conversation);
    if (live?.behind.some((item) => item.id === id) !== true) return false;
    live.stopBehind(id);
    return true;
  }

  /** Ends all of that everywhere, and nobody is told. */
  stopAllBehind(): number[] {
    const with_ = [...this.#live.values()].filter(
      ({ dead, behind }) => !dead && behind.length > 0,
    );
    for (const session of with_) session.stop();
    return with_.flatMap(({ saved }) => saved.conversation ?? []);
  }

  /** Core is back: what the last one cut off is told of, so that it goes on without the person asking. */
  tellCutOff(): void {
    for (const saved of this.#saved.all()) {
      const { behind = [], conversation } = saved;
      if (behind.length === 0) continue;
      saved.behind = [];
      if (conversation !== undefined) this.ops?.cutOff(conversation, behind);
      this.#saved.write(saved);
    }
  }

  #liveOf(conversation: number): Session | undefined {
    const key = this.#keys.get(conversation);
    const live = key === undefined ? undefined : this.#live.get(key);
    return live?.dead === false ? live : undefined;
  }

  /** Nothing to do for now: the process ends after a while, and the saved session waits. */
  #rest(key: string): void {
    const timer = setTimeout(() => {
      // What it left running would end with it.
      if ((this.#live.get(key)?.behind.length ?? 0) > 0) this.#rest(key);
      else void this.#leave(key);
    }, this.#options.quietMs ?? QUIET_MS);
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

  /** What Workstation told Claude Code beside a step's result, such as that the fence was in its way. */
  notedOn(id: string): string | undefined {
    return this.#sessionOf(id)?.notedOn(id);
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
    for (const session of all) session.closing();
    await Promise.all(
      all.map((session) => (session.busy ? session.letGo() : session.end())),
    );
    this.connections.close();
    this.#door.close();
  }
}

type PictureBlock = { type: "image"; data: string; mimeType: string };

const pictures = (input: Input): Block[] =>
  blocksOf(input).filter(({ type }) => type === "image");
