import { homedir } from "node:os";
import { resolve } from "node:path";
import {
  type ConversationInfo,
  failureWords,
  type TaskInfo,
  type Usage,
} from "@workstation/protocol";
import { MESSAGE_TASK } from "../../agent/tools/agent/tasks.ts";
import { COMMAND_TASK } from "../../agent/tools/command/task.ts";
import { WAIT_SIGNAL } from "../../agent/tools/wait/tool.ts";
import { given } from "../../base/shared/given.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import {
  devPath,
  devWorktree,
  mainTree,
} from "../../computer/worktrees/checkouts.ts";
import { endTurn, takeFreeTurn } from "../../computer/worktrees/folder-lock.ts";
import {
  type ConversationId,
  LiveDoc,
  type TaskGraph,
  type TaskGraphWatch,
  type TaskId,
  UsageDoc,
} from "../../models/engine/durable.ts";
import {
  subtractUsage,
  toUsage,
  ZERO_USAGE,
} from "../../models/engine/mapping.ts";
import { toTaskInfo } from "../../models/engine/tasks.ts";
import { context, HostPart } from "../host/part.ts";
import { type ActivityLog, answersIn, oneLine } from "../usage/activity-log.ts";
import { titleOf } from "../workspace/workspace.ts";

/** The signal a question for the owner parks on: `ask_human`, and admin steps waiting for approval. */
export const ASK_SIGNAL = "workstation.ask-answer";

type Spent = { total: Usage; models: Record<string, Usage> };
const NOTHING: Spent = { total: ZERO_USAGE, models: {} };

/** Why a run failed, for the owner. */
const inWords = (failure: { reason: string; detail?: string }): string =>
  failure.detail === undefined ? failure.reason : failureWords(failure.detail);

export class Runs extends HostPart {
  busy = new Set<number>();
  /** Those, and the ones an agent they started still owes a report: free to talk, but not done with their work. */
  unfinished = new Set<number>();
  /** Busy conversations' state for the lists: when their work started and whether it waits on the owner. */
  activity = new Map<
    number,
    { since: number; waiting: boolean; parked: boolean }
  >();
  /** What each busy conversation had spent when it started, for what the answer cost. */
  readonly #spentAt = new Map<number, Promise<Spent>>();
  /** What happened on this machine, for the Activity page. */
  activityLog: ActivityLog | undefined;
  /** Set while Core stops gracefully: no new turns start. */
  draining = false;
  /** Everything is being stopped: nothing new starts because an answer ended. */
  quiet = false;
  /** The folders Athena's own edits hold now (refuseEdit). */
  readonly #editTurns = new Set<string>();
  /** Why each conversation's last run ended without an answer, read from Durable when it stops being busy. */
  readonly failures = new Map<number, string>();
  /** Each conversation's newest finished answer, for what a notification says of it. */
  readonly #lastAnswers = new Map<
    number,
    NonNullable<ConversationInfo["lastAnswer"]>
  >();
  /** The task graph as clients see it, and its JSON, to publish only changes. */
  tasks: TaskInfo[] = [];
  /** When this process first saw each live task, for how long it has run. */
  readonly #taskSeen = new Map<number, number>();
  #tasksJson = "[]";
  graph: TaskGraphWatch | undefined;
  /** Told when a conversation's run ended, with why when it failed. */
  onEnded: (id: number, error: string | undefined) => void = () => {};

  /** Stops one live task and the work it owns, such as a subagent and its child. */
  async stopTask(id: number): Promise<void> {
    if (!this.tasks.some((task) => task.id === id))
      throw new WorkspaceError(404, "No such task is running.");
    await this.env.harness.abortTask(id as TaskId, context);
  }

  /**
   * Why Athena may not edit `path` now, or undefined when she may. In a project with Dev worktree on she edits only that
   * worktree, and takes the turn its workers take, until her own turn ends (#watchBusy).
   */
  async refuseEdit(id: number, path: string): Promise<string | undefined> {
    if (id !== this.store.coordinatorId) return undefined;
    const target = resolve(
      this.store.root(),
      path.replace(/^~(?=\/)/, homedir()),
    );
    const inside = (folder: string) => target.startsWith(`${folder}/`);
    for (const project of this.store.state.projects) {
      const folder = project.folders[0];
      if (project.isolation !== true || folder === undefined) continue;
      const top = (await mainTree(folder)) ?? folder;
      if (inside(top)) {
        const dev = await devWorktree(folder);
        if (dev !== undefined && dev.owners !== true)
          return `${project.name} is changed only in its dev worktree: use ${dev.path} instead of ${top}.`;
      }
      const place = inside(devPath(top)) ? devPath(top) : inside(top) && top;
      if (place === false) continue;
      const key = `edits:${place}`;
      if (!takeFreeTurn(place, key))
        return `A worker of ${project.name} is changing ${place} now. Wait for its report, or send this change to that work as a follow-up; do not make it another way.`;
      this.#editTurns.add(key);
    }
    return undefined;
  }

  /** Busy conversations are the ones with live work: Durable's task graph says which. */
  async watchBusy(): Promise<void> {
    const watch = await this.env.harness.watchTaskGraph(context);
    this.graph = watch;
    const update = async (graph: TaskGraph) => {
      const busy = new Set<number>();
      const unfinished = new Set<number>();
      for (const task of Object.values(graph.tasks)) {
        if (task.background) continue;
        unfinished.add(task.conversationId);
        // It only waits for another agent's report, while its conversation goes on.
        if (task.kind !== MESSAGE_TASK) busy.add(task.conversationId);
      }
      const now = Date.now();
      const tasks = Object.values(graph.tasks)
        .map(toTaskInfo)
        .sort((a, b) => a.id - b.id)
        .map((task) => {
          const since = this.#taskSeen.get(task.id) ?? now;
          this.#taskSeen.set(task.id, since);
          const about = this.env.tools.commands.get(task.id)?.command;
          return {
            ...task,
            since,
            ...(task.kind !== COMMAND_TASK || about === undefined
              ? {}
              : { about: about.replace(/\s+/g, " ").slice(0, 200) }),
          };
        });
      const live = new Set(tasks.map((task) => task.id));
      for (const id of this.#taskSeen.keys())
        if (!live.has(id)) this.#taskSeen.delete(id);
      const activity: Runs["activity"] = new Map();
      for (const task of tasks) {
        if (task.background || task.kind === MESSAGE_TASK) continue;
        const waiting =
          task.signals?.some((signal) => signal.startsWith(ASK_SIGNAL)) ??
          false;
        const known = activity.get(task.conversationId);
        // Each step of an answer is a task of its own: the work began with the first of them, not with the one that runs.
        const begun = known ?? this.activity.get(task.conversationId);
        activity.set(task.conversationId, {
          since: Math.min(begun?.since ?? now, task.since),
          waiting: (known?.waiting ?? false) || waiting,
          parked:
            known?.parked === true ||
            task.signals?.includes(WAIT_SIGNAL) === true,
        });
      }
      const tasksJson = JSON.stringify(tasks);
      const same =
        busy.size === this.busy.size &&
        [...busy].every((id) => this.busy.has(id));
      if (same && tasksJson === this.#tasksJson) return;
      const stopped = [...this.busy].filter((id) => !busy.has(id));
      const over = [...this.unfinished].filter((id) => !unfinished.has(id));
      this.unfinished = unfinished;
      if (stopped.includes(this.store.coordinatorId)) {
        for (const key of this.#editTurns) endTurn(key);
        this.#editTurns.clear();
      }
      // A new run clears the last one's failure, as Durable does.
      for (const id of busy) this.failures.delete(id);
      for (const id of busy)
        if (!this.busy.has(id)) this.#spentAt.set(id, this.#spent(id));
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
          this.readFailures([...new Set([...stopped, ...over])]).then(
            (found) => {
              for (const [id, failure] of found) {
                if (!stopped.includes(id)) continue;
                void this.#logAnswer(id, failure, before.get(id)?.since);
                void this.host.studioWork.ended(id, failure).catch((error) =>
                  this.env.log.warn(
                    "could not keep how a studio's work ended",
                    {
                      error,
                    },
                  ),
                );
                this.onEnded(
                  id,
                  failure === undefined || failure.reason === "aborted"
                    ? undefined
                    : inWords(failure),
                );
              }
              return this.host.handoffs.tellDelegators(
                new Map([...found].filter(([id]) => over.includes(id))),
              );
            },
          ),
          this.env.log,
          "settle what ended",
        );
      for (const id of stopped) {
        if (!this.quiet) this.host.review.learnFrom(id);
        // A helper is done with its answer, and nobody would read what it left running.
        if (this.host.hooks.isHelper(id)) this.host.commands.stopAll(id);
      }
      this.host.questions.watchQuestions();
      void this.host.questions.expireOrphaned(live).catch((error: unknown) =>
        this.env.log.warn("could not settle questions of stopped workers", {
          error,
        }),
      );
      if (stopped.length > 0) await this.host.work.reconcileStandalone(stopped);
    };
    await update(watch.value);
    watch.start(async (call) => {
      if (call.kind === "value") await update(call.value);
    });
  }

  /** What a busy conversation has spent, in tokens, since its work started. */
  async spentNow(id: number): Promise<number> {
    const before = await this.#spentAt.get(id);
    return before === undefined
      ? 0
      : subtractUsage((await this.#spent(id)).total, before.total).totalTokens;
  }

  async #spent(id: number): Promise<Spent> {
    const usage = await this.env.harness
      .snapshot(UsageDoc, id as ConversationId, context)
      .catch(() => undefined);
    return toUsage(usage) ?? NOTHING;
  }

  /** Writes down the answer that just ended in a conversation. */
  async #logAnswer(
    id: number,
    failure: { reason: string; detail?: string } | undefined,
    since: number | undefined,
  ): Promise<void> {
    const log = this.activityLog;
    const stored = this.store.find(id);
    const begun = this.#spentAt.get(id);
    this.#spentAt.delete(id);
    try {
      const helpers = await this.host.answers
        .countHelpers(id)
        .catch((error: unknown) => {
          this.env.log.warn("could not count helpers", { error });
          return {};
        });
      // Without its start what it spent is not known, and counts as nothing.
      const now = await this.#spent(id);
      const before = (await begun) ?? now;
      const spent = subtractUsage(now.total, before.total);
      await this.host.answers
        .ended(id, {
          ...{ since, before, now, helpers },
          failure: failure?.reason,
        })
        .catch((error: unknown) =>
          this.env.log.warn("could not write an answer's row", { error }),
        );
      if (stored === undefined) return;
      const last = answersIn(
        (await this.host.channels.page(id, undefined, 20)).items,
      ).at(-1);
      // An older one is still the newest after a run that wrote none, such as a summary of older messages.
      if (
        failure === undefined &&
        last !== undefined &&
        last.at >= (since ?? 0)
      ) {
        this.#lastAnswers.set(id, { at: last.at, text: last.text ?? "" });
        this.store.publish();
      }
      if (log === undefined) return;
      // Nothing was written, such as a summary of older messages: not an answer.
      if (last === undefined && failure === undefined) return;
      const why = failure === undefined ? undefined : inWords(failure);
      const ref = this.host.models.modelFor(this.store.state, stored);
      log.add({
        at: Date.now(),
        ...last,
        // The run ended without a failure, whatever its last message was.
        ...(failure === undefined ? { outcome: "answered" } : {}),
        ...(since === undefined ? {} : { ms: Date.now() - since }),
        ...(failure === undefined || why === undefined
          ? {}
          : {
              outcome: failure.reason === "aborted" ? "stopped" : "failed",
              ...(failure.reason === "aborted" ? {} : { text: oneLine(why) }),
            }),
        kind: "answer",
        conversationId: id,
        title: titleOf(stored),
        tokens: spent.totalTokens,
        cost: spent.cost,
        ...(ref === undefined
          ? {}
          : { model: `${ref.provider}/${ref.modelId}` }),
      });
    } catch (error) {
      this.env.log.warn("could not write down an answer", { error });
    }
  }

  /** The first time, the log starts with what each conversation's newest messages say. */
  async fillActivity(): Promise<void> {
    const log = this.activityLog;
    if (log?.fresh !== true) return;
    for (const { id, title } of this.store.state.conversations)
      try {
        const { items } = await this.host.channels.page(id, undefined, 100);
        log.add(
          ...answersIn(items).map((answer) => ({
            ...answer,
            kind: "answer" as const,
            conversationId: id,
            title,
          })),
        );
      } catch (error) {
        this.env.log.warn("could not read what a conversation did", { error });
      }
  }

  /**
   * Reads why each conversation's last run failed, if it did, and tells clients when that changed. Returns each
   * conversation still idle with its failure (reason and detail), or undefined when its run ended without one.
   */
  async readFailures(
    ids: readonly number[],
  ): Promise<Map<number, { reason: string; detail?: string } | undefined>> {
    const idle = new Map<
      number,
      { reason: string; detail?: string } | undefined
    >();
    try {
      const found = await this.env.harness.commit(async (tx) => {
        const result = new Map<number, string | undefined>();
        for (const id of ids) {
          const live = await tx.doc(LiveDoc, id as ConversationId);
          const reason = live.runFailure?.reason;
          // A reset is the owner's own doing, not a failure to point out; a stop is kept apart from failures.
          // What the model's provider said goes in plain words; the raw text stays in the conversation.
          const detail = live.runFailure?.detail;
          result.set(
            id,
            reason === "reset"
              ? undefined
              : reason === "model_error" && detail !== undefined
                ? failureWords(detail)
                : reason,
          );
          if (!this.busy.has(id))
            idle.set(
              id,
              reason === undefined || reason === "reset"
                ? undefined
                : {
                    reason,
                    ...given({ detail: live.runFailure?.detail }),
                  },
            );
        }
        return result;
      }, context);
      let changed = false;
      for (const [id, reason] of found) {
        // It started again meanwhile: that run's outcome is not known yet.
        if (this.busy.has(id) || this.failures.get(id) === reason) continue;
        if (reason === undefined) this.failures.delete(id);
        else this.failures.set(id, reason);
        changed = true;
      }
      if (changed) this.store.publish();
    } catch (error) {
      this.env.log.warn("could not read how runs ended", { error });
    }
    return idle;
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
    const ended = this.busy.has(id) ? undefined : this.failures.get(id);
    const lastAnswer = this.#lastAnswers.get(id);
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
