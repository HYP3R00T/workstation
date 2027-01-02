// Which conversations work now, and what follows when one begins or ends: Durable's task graph says so.
import type { ConversationInfo, TaskInfo } from "@workstation/protocol";
import { inBackground } from "../../base/shared/in-background.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type {
  TaskGraph,
  TaskGraphWatch,
  TaskId,
} from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";
import { inWords } from "./failures.ts";
import { type Activity, LiveTasks } from "./live-tasks.ts";

export class Runs extends HostPart {
  busy = new Set<number>();
  /** Those, and the ones an agent they started still owes a report: free to talk, but not done with their work. */
  unfinished = new Set<number>();
  activity: Activity = new Map();
  /** Set while Core stops gracefully: no new turns start. */
  draining = false;
  /** Everything is being stopped: nothing new starts because an answer ended. */
  quiet = false;
  /** The task graph as clients see it, and its JSON, to publish only changes. */
  tasks: TaskInfo[] = [];
  #tasksJson = "[]";
  readonly #live = new LiveTasks();
  graph: TaskGraphWatch | undefined;
  /** Told when a conversation's run ended, with why when it failed. */
  onEnded: (id: number, error: string | undefined) => void = () => {};

  /** Whether Core saw a live task begin, so that its `since` is right. */
  sawBegin(taskId: number): boolean {
    return this.#live.saw(taskId);
  }

  /** Stops one live task and the work it owns, such as a subagent and its child. */
  async stopTask(id: number): Promise<void> {
    if (!this.tasks.some((task) => task.id === id))
      throw new WorkspaceError(404, "No such task is running.");
    await this.env.harness.abortTask(id as TaskId, context);
  }

  /** Busy conversations are the ones with live work: Durable's task graph says which. */
  async watchBusy(): Promise<void> {
    const watch = await this.env.harness.watchTaskGraph(context);
    this.graph = watch;
    // What the first look finds began before Core did.
    let started = false;
    const update = async (graph: TaskGraph) => {
      const { busy, unfinished, activity, tasks } = this.#live.read(
        graph,
        this.activity,
        (id) => this.env.tools.commands.get(id)?.command,
      );
      const tasksJson = JSON.stringify(tasks);
      const same =
        busy.size === this.busy.size &&
        [...busy].every((id) => this.busy.has(id));
      if (same && tasksJson === this.#tasksJson) return;
      const stopped = [...this.busy].filter((id) => !busy.has(id));
      const over = [...this.unfinished].filter((id) => !unfinished.has(id));
      this.unfinished = unfinished;
      if (stopped.includes(this.store.coordinatorId)) this.host.editTurns.end();
      for (const id of busy) {
        this.host.failures.clear(id);
        if (!this.busy.has(id)) this.host.answerLog.began(id, started);
      }
      if (
        this.store.state.conversations.some(
          (item) => item.failureSeen === true && busy.has(item.id),
        )
      )
        inBackground(
          this.host.inbox.seeFailures((id) => busy.has(id), undefined),
          this.env.log,
          "take back that failures were seen",
        );
      const before = this.activity;
      this.activity = activity;
      this.tasks = tasks;
      this.#tasksJson = tasksJson;
      this.host.versions.ended(stopped, busy.size);
      this.busy = busy;
      this.host.workerRuns.changed();
      this.store.publish();
      if (stopped.length + over.length > 0)
        inBackground(
          this.#settle(stopped, over, before),
          this.env.log,
          "settle what ended",
        );
      for (const id of stopped) {
        if (!this.quiet) this.host.review.learnFrom(id);
        // A helper is done with its answer, and nobody would read what it left running.
        if (this.host.hooks.isHelper(id)) this.host.commands.stopAll(id);
      }
      this.host.questions.watchQuestions();
      void this.host.questions
        .expireOrphaned(new Set(tasks.map((task) => task.id)))
        .catch((error: unknown) =>
          this.env.log.warn("could not settle questions of stopped workers", {
            error,
          }),
        );
      if (stopped.length > 0) await this.host.work.reconcileStandalone(stopped);
    };
    await update(watch.value);
    started = true;
    watch.start(async (call) => {
      if (call.kind === "value") await update(call.value);
    });
  }

  /** Tells everyone who waits for it how the work of these conversations ended. */
  async #settle(
    stopped: readonly number[],
    over: readonly number[],
    before: Activity,
  ): Promise<void> {
    const found = await this.host.failures.read([
      ...new Set([...stopped, ...over]),
    ]);
    for (const [id, failure] of found) {
      if (!stopped.includes(id)) continue;
      void this.host.answerLog.ended(id, failure, before.get(id)?.since);
      void this.host.team.ended(id, failure).catch((error) =>
        this.env.log.warn("could not tell Athena what an agent found", {
          error,
        }),
      );
      void this.host.studioWork.ended(id, failure).catch((error) =>
        this.env.log.warn("could not keep how a studio's work ended", {
          error,
        }),
      );
      this.onEnded(
        id,
        failure === undefined || failure.reason === "aborted"
          ? undefined
          : inWords(failure),
      );
    }
    await this.host.handoffs.tellDelegators(
      new Map([...found].filter(([id]) => over.includes(id))),
    );
  }

  /** What the lists show beside a conversation: how long it has worked, whether it waits on the owner, how it failed. */
  runState(
    id: number,
  ): Pick<
    ConversationInfo,
    | "busySince"
    | "waiting"
    | "queued"
    | "waitsForMemory"
    | "failure"
    | "stopped"
    | "lastAnswer"
  > {
    const activity = this.busy.has(id) ? this.activity.get(id) : undefined;
    const ended = this.busy.has(id) ? undefined : this.host.failures.of(id);
    const lastAnswer = this.host.answerLog.last(id);
    return {
      ...(lastAnswer === undefined ? {} : { lastAnswer }),
      ...(this.host.workerRuns.queued(id) ? { queued: true } : {}),
      ...(this.host.workerRuns.waitsForMemory(id)
        ? { waitsForMemory: true }
        : {}),
      ...(activity === undefined ? {} : { busySince: activity.since }),
      ...(activity?.waiting === true || this.host.spending.waiting(id)
        ? { waiting: true }
        : {}),
      ...(ended === undefined
        ? {}
        : ended === "aborted"
          ? { stopped: true }
          : { failure: ended }),
    };
  }

  /**
   * Stops starting new turns and waits until every turn has ended or sleeps, on the owner or on `wait`, at most `timeoutMs`. A turn
   * still running then is cut off by the close that follows and continues when Core starts again. Returns the
   * conversations that were still running.
   */
  async drain(timeoutMs: number): Promise<number[]> {
    this.draining = true;
    const deadline = Date.now() + timeoutMs;
    const running = () =>
      [...this.activity]
        .filter(
          ([id, activity]) =>
            !activity.waiting &&
            !activity.parked &&
            !this.host.spending.waiting(id),
        )
        .map(([id]) => id);
    while (running().length > 0 && Date.now() < deadline)
      await new Promise((done) => setTimeout(done, 250));
    return running();
  }
}
