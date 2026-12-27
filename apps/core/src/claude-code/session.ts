// One running Claude Code: started for a conversation, given its messages, and held at each step until Workstation has
// let the step go. It outlives a single answer, and ends when the conversation has been quiet for a while; the session
// it saved goes on in the next one.
import type { ChildProcess } from "node:child_process";
import type { Socket } from "node:net";
import { createInterface } from "node:readline";
import type { Tool } from "../engine/ai.ts";
import { room } from "../fence/room.ts";
import type { Logger } from "../logging/logger.ts";
import { promised } from "../shared/promised.ts";
import {
  allowed,
  type Door,
  type HookAsk,
  type HookSays,
  type McpResult,
  type McpTool,
  parsedOr,
  refused,
  type Visitor,
} from "./door.ts";
import type { Guard } from "./guard.ts";
import { HelperSteps } from "./helper-steps.ts";
import {
  launch,
  offeredBy,
  ownTools,
  type Start,
  signatureOf,
} from "./launch.ts";
import { doneThere, newNames, OWN_SERVER, shownAs, switchOf } from "./names.ts";
import { notForHelpers, notForYou, nowOn } from "./notes.ts";
import type { Block } from "./request.ts";
import type { Said } from "./said.ts";
import { beganAt, type Saved, type SavedSessions } from "./saved.ts";
import { readTranscript, type StepResult, textIn } from "./transcript.ts";
import { type Behind, endedIn, saidOf, UnderWay } from "./under-way.ts";

/** How long it gets to end by itself. */
const GRACE_MS = 5000;

export class Session implements Visitor {
  readonly saved: Saved;
  readonly signature: string;
  readonly start: Start;
  readonly #store: SavedSessions;
  readonly #guard: Guard;
  readonly #tools: readonly Tool[];
  /** Claude Code's own tools it was started with, those only its helpers may use among them. */
  readonly #started: ReadonlySet<string>;
  /** The agents it can start by name, which it only reads when it starts. */
  readonly #agents: ReadonlySet<string>;
  /** What is on for the conversation itself, and for its helpers. */
  #offered: ReadonlySet<string>;
  #helpers: ReadonlySet<string>;
  readonly #process: ChildProcess;
  readonly #leave: () => void;
  readonly #log: Logger;
  readonly #ended = promised<void>();
  /** Steps waiting for a yes or no, and those decided before they asked. */
  readonly #asking = new Map<string, (says: HookSays) => void>();
  readonly #decided = new Map<string, HookSays>();
  /** What came of Claude Code's own steps. */
  readonly #results = new Map<string, StepResult>();
  readonly #waiting = new Map<string, (result: StepResult) => void>();
  /** Calls of Workstation's tools that arrived, and what they came to. */
  readonly #arrived = new Map<string, ReturnType<typeof promised<void>>>();
  readonly #answers = new Map<string, ReturnType<typeof promised<McpResult>>>();
  /** Told what a helper is doing, by the step that started it. */
  readonly #watchers = new Map<string, (line: string) => void>();
  /** The steps of the round under way that Workstation shows. */
  #round = new Set<string>();
  /** What was said beside the result of each step. */
  readonly #noted = new Map<string, string>();
  readonly #helping: HelperSteps;
  /** Its commands and helpers that run now, before or behind the turn. */
  readonly #underWay: UnderWay;
  /** Turns of its own in which nothing was answered: each still says that it ended, which ends no answer of ours. */
  #notBegun = 0;
  /** What Workstation's hooks added to results after Claude Code had them. */
  #remarks: string[] = [];
  /** The end of a round, held until Workstation goes on; and what it went on with, when that came first. */
  #held: ((says: HookSays) => void) | undefined;
  #note: { text: string } | undefined;
  #hear: ((said: Said) => void) | undefined;
  readonly #unheard: Said[] = [];
  #asked = 0;
  onLimits: (info: Record<string, unknown>) => void = () => {};
  dead = false;
  /** It answered at all: a session that cannot be continued ends before that. */
  begun = false;
  #errors = "";
  /** Workstation ends it itself, so what it left running is not cut off by chance. */
  #meant = false;
  /** Core closes: what is cut off is told of when it is back. */
  #closing = false;

  constructor(
    door: Door,
    store: SavedSessions,
    saved: Saved,
    start: Start,
    guard: Guard,
    log: Logger,
  ) {
    this.saved = saved;
    this.signature = signatureOf(start);
    this.start = start;
    this.#store = store;
    this.#guard = guard;
    this.#helping = new HelperSteps(guard.helperDid);
    this.#underWay = new UnderWay(
      (id) => this.#ask({ subtype: "background_tasks", tool_use_id: id }),
      () => guard.steered(),
      () => this.#behindChanged(),
    );
    this.#tools = start.tools;
    this.#started = new Set(ownTools(start));
    this.#agents = new Set(Object.keys(start.agents.agents));
    this.#offered = offeredBy(start);
    this.#helpers = start.helpers;
    this.#log = log;
    const way = door.admit(this);
    this.#leave = way.leave;
    this.#process = launch(start, saved, store, way);
    const { pid } = this.#process;
    const began = pid === undefined ? undefined : beganAt(pid);
    if (pid !== undefined && began !== undefined)
      saved.process = { pid, began };
    store.write(saved);
    this.#listen();
  }

  #listen(): void {
    const { stdin, stdout, stderr } = this.#process;
    // It ended before it read everything: `exit` says so.
    stdin?.on("error", () => {});
    if (stdout !== null)
      createInterface({ input: stdout }).on("line", (line) => {
        let said: Said;
        try {
          said = JSON.parse(line) as Said;
        } catch {
          return;
        }
        this.#take(said);
      });
    stderr?.on("data", (part: Buffer) => {
      this.#errors = (this.#errors + part.toString("utf8")).slice(-2000);
    });
    const gone = (why?: string) => {
      if (this.dead) return;
      this.dead = true;
      this.#leave();
      this.#ended.keep();
      this.#cutOff();
      void this.#settleWaiting();
      for (const { keep } of this.#arrived.values()) keep();
      this.#say({ type: "gone", result: why ?? this.#errors.trim() });
    };
    this.#process.on("error", (error) => {
      this.#errors = error.message;
      gone();
    });
    this.#process.on("close", (code) => gone(room.whyEnded(code)));
  }

  #behindChanged(): void {
    if (this.dead) return;
    this.saved.behind = this.#underWay.behind;
    this.#store.write(this.saved);
    this.#guard.behindChanged();
  }

  /** Its process is gone, and what went on behind the turn with it. */
  #cutOff(): void {
    const { behind } = this;
    if (behind.length === 0 || this.#closing) return;
    this.saved.behind = [];
    this.#store.write(this.saved);
    this.#guard.behindChanged();
    if (!this.#meant) this.#guard.cutOff(behind);
  }

  /** It ended with steps under way: what it saved of them, or that nobody knows. */
  async #settleWaiting(): Promise<void> {
    if (this.#waiting.size === 0) return;
    const saved = await readTranscript(this.saved.transcript);
    for (const [id, tell] of this.#waiting)
      tell(
        saved?.results.get(id) ?? {
          content:
            "Claude Code ended while this ran. It may be done, half done or not done: look before you do it again.",
          isError: true,
        },
      );
    this.#waiting.clear();
  }

  #take(said: Said): void {
    if (said.type === "rate_limit_event") {
      this.onLimits(said.rate_limit_info ?? {});
      return;
    }
    if (said.type === "system") {
      if (said.subtype === "init") {
        this.begun = true;
        if (said.session_id !== undefined) this.saved.session = said.session_id;
      }
      // As it goes on from its file it asks after what ended in the background without its knowing, all in one such turn.
      if (said.reason === "unfinished_at_resume") this.#notBegun = 1;
      this.#underWay.hear(said, (id) => this.#round.has(id));
      const line = said.summary ?? said.description;
      if (
        said.subtype?.startsWith("task_") === true &&
        said.tool_use_id !== undefined &&
        line !== undefined
      )
        this.#watchers.get(said.tool_use_id)?.(line);
      return;
    }
    if (typeof said.parent_tool_use_id === "string") return;
    if (said.type === "user") {
      const { content } = said.message ?? {};
      if (!Array.isArray(content)) return;
      for (const part of content as {
        type: string;
        tool_use_id?: string;
        content?: unknown;
        is_error?: boolean;
      }[]) {
        if (part.type !== "tool_result" || part.tool_use_id === undefined)
          continue;
        const result = {
          content: part.content,
          isError: part.is_error === true,
        };
        const id = part.tool_use_id;
        this.#results.set(id, result);
        this.#waiting.get(id)?.(result);
        this.#waiting.delete(id);
        this.#arrived.get(id)?.keep();
      }
      return;
    }
    if (said.type === "result" && this.#notBegun > 0 && said.num_turns === 0) {
      this.#notBegun--;
      return;
    }
    if (said.type === "stream_event" || said.type === "result") this.#say(said);
  }

  #say(said: Said): void {
    if (this.#hear === undefined) this.#unheard.push(said);
    else this.#hear(said);
  }

  /** Hears what it says from now on, and what it said while nobody listened. */
  listen(hear: ((said: Said) => void) | undefined): void {
    this.#hear = hear;
    while (this.#hear !== undefined && this.#unheard.length > 0)
      this.#hear(this.#unheard.shift() as Said);
  }

  /** A step it is about to take, which Workstation shows. */
  announce(
    id: string,
    call: { tool: string; input: Record<string, unknown>; own: boolean },
  ): void {
    if (this.#round.size === 0) {
      // Only now: Workstation can be done with a call before Claude Code gets to it.
      for (const over of [
        this.#results,
        this.#decided,
        this.#asking,
        this.#arrived,
        this.#answers,
        this.#noted,
      ])
        over.clear();
      this.saved.calls = {};
      this.#note = undefined;
    }
    this.#round.add(id);
    this.saved.calls[id] = call;
    this.#store.write(this.saved);
  }

  /** Whether it stands at the end of a round of steps, waiting to be told to go on. */
  get inRound(): boolean {
    return this.#round.size > 0;
  }

  remark(text: string): void {
    this.#remarks.push(text);
  }

  /**
   * Takes what is switched on now. False where that holds a tool it was not started with: it has to be started again
   * for that.
   */
  offer(start: Start): boolean {
    const now = offeredBy(start);
    const had = new Set(this.#tools.map(({ name }) => name));
    if (
      ownTools(start).some((name) => !this.#started.has(name)) ||
      [...now].some(
        (name) => !doneThere(name, start.threads) && !had.has(name),
      ) ||
      Object.keys(start.agents.agents).some((name) => !this.#agents.has(name))
    )
      return false;
    const added = newNames(this.#offered, now, start.threads);
    this.#offered = now;
    this.#helpers = start.helpers;
    if (added.length > 0) this.remark(nowOn(added));
    return true;
  }

  /** What was still to be said at the end of the round, for the session that takes its place. */
  untold(start: Start): string {
    const names = newNames(this.#offered, offeredBy(start), start.threads);
    return [
      ...this.#remarks,
      ...(names.length === 0 ? [] : [nowOn(names)]),
    ].join("\n\n");
  }

  /** A message came that is to join the work: what holds up the turn goes on behind it. */
  makeWay(): Promise<void> {
    return this.#underWay.makeWay();
  }

  /** Something of its still runs behind the turn, and would end with it. */
  get behind(): Behind[] {
    return this.#underWay.behind;
  }

  /** Whether an agent of its works now. */
  works(agent: string): boolean {
    return !this.dead && this.#underWay.has(agent);
  }

  /** Ends one thing that goes on behind the turn. It is told of as anything else that ends there. */
  stopBehind(id: string): void {
    this.#ask({ subtype: "stop_task", task_id: id });
  }

  /** It answers or takes steps, so it cannot simply be ended. */
  get busy(): boolean {
    return this.inRound || this.#hear !== undefined;
  }

  /** The round is over in Workstation: it goes on, with this said to it first. */
  goOn(said: string): void {
    const note = [...this.#remarks, said].filter((text) => text !== "");
    this.#remarks = [];
    this.#round = new Set();
    this.#note = { text: note.join("\n\n") };
    this.#release();
  }

  #release(): void {
    if (this.#held === undefined || this.#note === undefined) return;
    const { text } = this.#note;
    this.#held(
      text === ""
        ? {}
        : {
            hookSpecificOutput: {
              hookEventName: "PostToolBatch",
              additionalContext: text,
            },
          },
    );
    this.#held = undefined;
    this.#note = undefined;
  }

  tell(content: readonly Block[]): void {
    this.#write({
      type: "user",
      message: { role: "user", content },
      parent_tool_use_id: null,
    });
  }

  #ask(request: Record<string, unknown>): void {
    this.#write({
      type: "control_request",
      request_id: `ws-${++this.#asked}`,
      request,
    });
  }

  #write(line: unknown): void {
    this.#process.stdin?.write(`${JSON.stringify(line)}\n`);
  }

  // What Claude Code asks.

  async hook(ask: HookAsk): Promise<HookSays> {
    if (ask.agent_id === undefined && ask.transcript_path !== undefined)
      if (this.saved.transcript !== ask.transcript_path) {
        this.saved.transcript = ask.transcript_path;
        this.#store.write(this.saved);
      }
    const {
      hook_event_name: event,
      tool_name: tool = "",
      tool_use_id: id = "",
      tool_input: input = {},
    } = ask;
    if (event === "PreToolUse")
      return ask.agent_id === undefined
        ? this.#mayRun(id, tool)
        : this.#helping.asked(
            ask,
            await this.#helperMay(tool, input, ask.agent_type),
          );
    if (event === "PostToolUse" || event === "PostToolUseFailure") {
      const says = this.#after(
        ...([event, id, tool, ask.tool_response ?? ask.error] as const),
      );
      if (ask.agent_id !== undefined)
        this.#helping.did(ask, this.#noted.get(id));
      return says;
    }
    if (ask.agent_id !== undefined) return {};
    if (event === "UserPromptSubmit") {
      const ended = endedIn(ask.prompt);
      if (ended === undefined) return {};
      // It would answer where nobody listens. The conversation is told instead, and asks it in the usual way.
      this.#notBegun++;
      this.#guard.ended(ended.id, await saidOf(ended));
      return { decision: "block", reason: "Workstation passes this on." };
    }
    if (event === "PostCompact") {
      this.saved.summary = {
        text: ask.compact_summary ?? "",
        inputs: this.saved.inputs,
        last: this.saved.last,
      };
      // What it was told since it began is only in the summary now, if at all.
      this.saved.told = this.saved.first;
      this.#store.write(this.saved);
      return {};
    }
    if (event !== "PostToolBatch") return {};
    // Only unseen steps: nothing for Workstation to do.
    if (this.#round.size === 0 && this.#note === undefined) return {};
    const { promise, keep } = promised<HookSays>();
    this.#held = keep;
    this.#release();
    return promise;
  }

  #mayRun(id: string, tool: string): Promise<HookSays> | HookSays {
    // Workstation's own tools are decided on where they run, in Core; unseen ones only look for a tool.
    if (shownAs(tool, {})?.own !== false) return allowed();
    const by = switchOf(tool);
    if (by !== undefined && !this.#offered.has(by))
      return refused(notForYou(tool));
    const known = this.#decided.get(id);
    if (known !== undefined) return known;
    return new Promise((resolve) => this.#asking.set(id, resolve));
  }

  async #helperMay(
    tool: string,
    input: Record<string, unknown>,
    helper = "",
  ): Promise<HookSays> {
    if (tool.startsWith(`mcp__${OWN_SERVER}__`))
      return refused(
        "A helper cannot use Workstation's own tools. Say in your report what should be done with it.",
      );
    const by = switchOf(tool);
    const has =
      by === undefined ||
      this.#helpers.has(by) ||
      this.#guard.leads(helper, by);
    if (!has) return refused(notForHelpers(tool));
    try {
      const why = await this.#guard.helperStep(tool, input);
      return why === undefined
        ? allowed(await this.#guard.prepare(tool, input))
        : refused(why);
    } catch (error) {
      return refused(error instanceof Error ? error.message : String(error));
    }
  }

  /** A result on its way to the model: without secrets, and with what Workstation has to say about it. */
  #after(event: string, id: string, tool: string, response: unknown): HookSays {
    const text = JSON.stringify(response) ?? "";
    const hidden = this.#guard.mask(text);
    const input = this.saved.calls[id]?.input ?? this.#helping.input(id) ?? {};
    const remark = this.#guard.remark(tool, input, text);
    if (remark !== undefined) this.#noted.set(id, remark);
    const says: Record<string, unknown> = {
      ...(remark === undefined ? {} : { additionalContext: remark }),
      // A failure's text cannot be replaced: reach.ts sees to it that a command given secrets does not fail.
      ...(hidden === text || event !== "PostToolUse"
        ? {}
        : { updatedToolOutput: parsedOr(hidden) }),
    };
    return Object.keys(says).length === 0
      ? {}
      : { hookSpecificOutput: { hookEventName: event, ...says } };
  }

  #decide(id: string, says: HookSays): void {
    this.#decided.set(id, says);
    this.#asking.get(id)?.(says);
    this.#asking.delete(id);
  }

  // What Workstation does with its steps.

  /** Lets one of Claude Code's own steps run, and gives what came of it. */
  async run(
    id: string,
    input: Record<string, unknown>,
    watch: (line: string) => void,
  ): Promise<StepResult> {
    const call = this.saved.calls[id];
    const early = this.#results.get(id);
    if (early !== undefined || call === undefined)
      return early ?? { content: "It did not run.", isError: true };
    // Listens before it prepares: Claude Code may refuse the step itself meanwhile, and says so only once.
    const { promise, keep } = promised<StepResult>();
    this.#waiting.set(id, keep);
    this.#watchers.set(id, watch);
    try {
      const ready = await this.#guard.prepare(call.tool, input, watch);
      const refused = this.#results.get(id);
      if (refused !== undefined) return refused;
      call.startedAt = Date.now();
      this.#store.write(this.saved);
      this.#decide(id, allowed(ready));
      if (this.dead) await this.#settleWaiting();
      return await promise;
    } finally {
      this.#waiting.delete(id);
      this.#watchers.delete(id);
    }
  }

  /** Workstation is done with a call: one that did not run is refused, and one of Workstation's tools is answered. */
  finish(id: string, result: McpResult): void {
    const call = this.saved.calls[id];
    if (call === undefined) return;
    if (call.own) this.#answerFor(id).keep(result);
    else if (call.startedAt === undefined && !this.#results.has(id))
      this.#decide(id, refused(textIn(result.content)));
  }

  notedOn(id: string): string | undefined {
    return this.#noted.get(id);
  }

  resultOf(id: string): StepResult | undefined {
    return this.#results.get(id);
  }

  /** Resolves when Claude Code really calls the tool of Workstation's it announced, or has refused the call itself. */
  async arrival(id: string): Promise<StepResult | undefined> {
    await this.#arrivalOf(id).promise;
    return this.#results.get(id);
  }

  #arrivalOf(id: string) {
    const known = this.#arrived.get(id) ?? promised<void>();
    this.#arrived.set(id, known);
    if (this.dead || this.#results.has(id)) known.keep();
    return known;
  }

  #answerFor(id: string) {
    const known = this.#answers.get(id) ?? promised<McpResult>();
    this.#answers.set(id, known);
    return known;
  }

  tools(): McpTool[] {
    return this.#tools
      .filter(({ name }) => !doneThere(name, this.start.threads))
      .map(({ name, description, parameters }) => ({
        name,
        description,
        inputSchema: parameters,
        ...(this.#guard.rare(name)
          ? {}
          : { _meta: { "anthropic/alwaysLoad": true } }),
      }));
  }

  call(id: string): Promise<McpResult> {
    this.#arrivalOf(id).keep();
    return this.#answerFor(id).promise;
  }

  /** Lets it end by itself: it has nothing under way. */
  async end(): Promise<void> {
    this.#meant = true;
    this.#process.stdin?.end();
    const late = setTimeout(() => this.stop(), GRACE_MS);
    await this.#ended.promise;
    clearTimeout(late);
  }

  /** Stops it and what it runs. */
  stop(): void {
    this.#meant = true;
    this.#process.kill("SIGTERM");
    const hard = setTimeout(() => this.#process.kill("SIGKILL"), GRACE_MS);
    void this.#ended.promise.then(() => clearTimeout(hard));
  }

  closing(): void {
    // It may still say what a step does, to one that is no longer there.
    this.#watchers.clear();
    this.#closing = true;
  }

  /** Core closes: it is left to finish the command it is on, and then ends for want of anyone to ask. */
  letGo(): void {
    const { stdin, stdout, stderr } = this.#process;
    // Ending its input would have it stop the command.
    for (const pipe of [stdin, stdout, stderr])
      (pipe as Socket | null)?.unref();
    this.#process.unref();
    this.#log.debug("left Claude Code to finish", { key: this.saved.key });
  }
}
