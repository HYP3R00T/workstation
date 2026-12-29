import type {
  Item,
  UpdateWork,
  WorkItem,
  WorkOutcome,
} from "@workstation/protocol";
import {
  type AnswerMessage,
  hasOpenQuestions,
  reportOf,
} from "../../agent/tools/agent/child.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { type ConversationId, UsageDoc } from "../../models/engine/durable.ts";
import {
  toUsage,
  USER_ENTRY,
  type UserEntryData,
} from "../../models/engine/mapping.ts";
import { toolRuns } from "../../models/engine/tool-runs.ts";
import { context, HostPart } from "../host/part.ts";
import { answerTo } from "../usage/answer-news.ts";
import { newId, type WorkspaceState } from "../workspace/workspace.ts";
import {
  aboutReport,
  gradeReport,
  REPORT_QUESTIONS,
  retryMessage,
} from "./grade.ts";
import {
  finished,
  putWork,
  settled,
  workByHandoff,
  workKind,
  workTitle,
  workView,
} from "./work.ts";

export class WorkLedger extends HostPart {
  /** The ledger as the screens show it: rows with a question waiting for the owner read `waiting_on_owner`. */
  workShown(state: WorkspaceState): { work?: WorkItem[] } {
    if (state.work === undefined || state.work.length === 0) return {};
    return {
      work: workView(
        state.work,
        this.host.questions.questionsShown(state).questions ?? [],
      ),
    };
  }

  /** Adds a row to the ledger, or with `handoff` of a follow-up, moves the earlier row back to running. */
  async recordWork(input: {
    title: string;
    owner: WorkItem["owner"];
    projectId?: string | undefined;
    conversationId?: number | undefined;
    requestedBy?: number | undefined;
    state?: WorkItem["state"];
    handoff?: string | undefined;
    followUp?: string | undefined;
    result?: string | undefined;
    kind?: WorkItem["kind"];
  }): Promise<WorkItem> {
    const row = await this.store.change(async (state) => {
      const work = state.work ?? [];
      // A replayed delegation carries the same handoff: its row is already there.
      const same =
        input.handoff === undefined
          ? undefined
          : workByHandoff(work, input.handoff);
      if (same !== undefined) return { state, result: same };
      const now = Date.now();
      const previous =
        input.followUp === undefined
          ? undefined
          : workByHandoff(work, input.followUp);
      // A completed handoff is a separate piece of work; keep its result intact.
      const earlier =
        previous !== undefined && finished(previous.state)
          ? undefined
          : previous;
      const item: WorkItem =
        earlier !== undefined
          ? {
              ...earlier,
              state: input.state ?? "running",
              handoffs: [
                ...(earlier.handoffs ?? []),
                ...(input.handoff === undefined ? [] : [input.handoff]),
              ],
              updatedAt: now,
            }
          : {
              id: newId().slice(0, 8),
              title: workTitle(input.title),
              owner: input.owner,
              ...given({
                projectId: input.projectId,
                conversationId: input.conversationId,
                requestedBy: input.requestedBy,
              }),
              state: input.state ?? "running",
              ...(input.result === undefined || input.result.trim() === ""
                ? {}
                : { result: input.result.trim() }),
              ...(input.handoff === undefined
                ? {}
                : { handoffs: [input.handoff] }),
              kind: input.kind ?? workKind(input.title),
              createdAt: now,
              updatedAt: now,
            };
      if (earlier !== undefined && !finished(item.state)) delete item.outcome;
      return {
        state: {
          ...state,
          work: putWork(work, item),
        },
        result: item,
      };
    });
    // The first answer can already be durable before admin_delegate records its row.
    if (
      row.owner === "worker" &&
      row.projectId === undefined &&
      row.conversationId !== undefined &&
      !this.host.runs.busy.has(row.conversationId)
    )
      await this.reconcileStandalone([row.conversationId]);
    return row;
  }

  /** Changes one row: its state, result or title. `projectId` limits it to one project's rows. */
  updateWork(
    id: string,
    patch: UpdateWork,
    projectId?: string,
  ): Promise<WorkItem> {
    return this.store.change(async (state) => {
      const work = state.work ?? [];
      const row = work.find((item) => item.id === id.trim());
      if (
        row === undefined ||
        (projectId !== undefined && row.projectId !== projectId)
      )
        throw new WorkspaceError(404, `No work ${id} in the ledger.`);
      const item: WorkItem = {
        ...row,
        ...(patch.state === undefined ? {} : { state: patch.state }),
        ...(patch.title === undefined ? {} : { title: workTitle(patch.title) }),
        ...given({ kind: patch.kind, outcome: patch.outcome }),
        ...(patch.result === undefined
          ? {}
          : { result: patch.result.trim().slice(0, 2000) }),
        updatedAt: Date.now(),
      };
      if (
        patch.state !== undefined &&
        !finished(patch.state) &&
        patch.outcome === undefined
      )
        delete item.outcome;
      return { state: { ...state, work: putWork(work, item) }, result: item };
    });
  }

  /**
   * Moves the open row a conversation (or one of its handoffs) does to `next`, if there is one. A row that ends takes
   * the model, thinking level and tokens of the conversation that did it, and its outcome.
   */
  async settleWork(
    match: (row: WorkItem) => boolean,
    next: WorkItem["state"],
    result: string,
  ): Promise<void> {
    const open = (item: WorkItem) => !finished(item.state) && match(item);
    const found = (this.store.state.work ?? []).find(open);
    const ends = finished(next);
    const spent =
      ends && found?.conversationId !== undefined
        ? await this.doneBy(found.conversationId)
        : {};
    return this.store.update(async (state) => {
      const work = state.work ?? [];
      const row = work.find(open);
      if (row === undefined) return state;
      const item = settled(
        row,
        next,
        result,
        row.id === found?.id ? spent : {},
      );
      return { ...state, work: putWork(work, item) };
    });
  }

  /** Sets aside every row an agent works on, with why; a merge and work only listed stay as they are. */
  async park(why: string): Promise<void> {
    const underWay = (row: WorkItem) =>
      (row.state === "running" || row.state === "queued") &&
      (row.owner === "worker" || (row.handoffs?.length ?? 0) > 0);
    if (!(this.store.state.work ?? []).some(underWay)) return;
    await this.store.update(async (state) => ({
      ...state,
      work: (state.work ?? []).map((row) =>
        underWay(row)
          ? { ...row, state: "blocked", result: why, updatedAt: Date.now() }
          : row,
      ),
    }));
  }

  /** At startup: closes worker rows still "running" though the worker and whoever waits for it are idle. */
  async closeEndedWorkers(
    idle: ReadonlyMap<number, { reason: string } | undefined>,
  ): Promise<void> {
    const isOver = (row: WorkItem) =>
      row.owner === "worker" &&
      row.state === "running" &&
      row.conversationId !== undefined &&
      idle.has(row.conversationId) &&
      row.requestedBy !== undefined &&
      !this.host.runs.unfinished.has(row.requestedBy) &&
      this.store.state.conversations.some(
        (item) => item.id === row.conversationId && item.workerOf !== undefined,
      );
    if (!(this.store.state.work ?? []).some(isOver)) return;
    await this.store
      .update(async (state) => ({
        ...state,
        work: (state.work ?? []).map((row) =>
          isOver(row)
            ? {
                ...row,
                state: idle.get(row.conversationId as number)
                  ? "failed"
                  : "done",
                result: "Ended without its report being kept here; read it.",
                updatedAt: Date.now(),
              }
            : row,
        ),
      }))
      .catch((error: unknown) =>
        this.env.log.warn("could not close ended workers' rows", { error }),
      );
  }

  /** Settle standalone rows from their original durable submission. With no IDs, recover unfinished rows at startup. */
  async reconcileStandalone(ids?: readonly number[]): Promise<void> {
    for (const row of this.store.state.work ?? []) {
      const conversationId = row.conversationId;
      if (
        conversationId === undefined ||
        (ids !== undefined && !ids.includes(conversationId)) ||
        row.owner !== "worker" ||
        row.projectId !== undefined ||
        row.requestedBy === undefined ||
        row.result !== undefined ||
        row.state !== "running" ||
        !this.store.state.conversations.some(
          (item) => item.id === conversationId && item.workerOf === undefined,
        )
      )
        continue;
      await this.#reconcileStandaloneRow(row, conversationId).catch(
        (error: unknown) =>
          this.env.log.warn("could not reconcile standalone work", { error }),
      );
    }
  }

  async #reconcileStandaloneRow(
    row: WorkItem,
    conversationId: number,
  ): Promise<void> {
    // While what it handed out still runs, it only said that it waits.
    if (this.host.answerLog.handedOut(conversationId).length > 0) return;
    // What Athena handed on by its handoff; rows of older versions have only the first message.
    const handoff = row.handoffs?.at(-1);
    const report = await this.env.harness.commit(async (tx) => {
      const { items } = await tx.scanEntries(
        {
          conversationId: conversationId as ConversationId,
          order: "ascending",
        },
        200,
      );
      const first = items.find((entry) => entry.kind === USER_ENTRY);
      const data = first?.data as UserEntryData | undefined;
      const request =
        handoff ??
        (data?.from?.wake === "delegation" &&
        data.from.source.kind === "agent" &&
        data.from.source.conversationId === row.requestedBy
          ? data.clientId
          : undefined);
      if (request === undefined) return undefined;
      const submission = await tx.submissionByRequest(
        conversationId as ConversationId,
        request,
      );
      if (
        submission === undefined ||
        (submission.status !== "done" && submission.status !== "unanswered")
      )
        return undefined;
      const answer =
        submission.status === "done" && submission.type === "input"
          ? await tx.entry(submission.answer)
          : undefined;
      return reportOf(
        submission,
        answer?.model?.[0] as AnswerMessage | undefined,
        true,
      );
    }, context);
    if (report === undefined) return;
    if (handoff !== undefined && !report.failed) {
      const isIt = (item: Item) =>
        item.kind === "user" && item.from?.handoff === handoff;
      const said = await this.host.channels.back(conversationId, (items) =>
        items.some(isIt),
      );
      const asked = said.find(isIt);
      const last = asked === undefined ? "" : answerTo(said, asked);
      if (last !== "")
        Object.assign(report, { text: last, asks: hasOpenQuestions(last) });
    }
    if (!report.failed && !report.asks)
      await this.grade(conversationId, report.text, true);
    await this.settleWork(
      (item) =>
        item.id === row.id &&
        item.state === "running" &&
        item.result === undefined,
      report.failed ? "failed" : report.asks ? "blocked" : "done",
      report.text,
    );
    if (handoff !== undefined)
      await this.host.specialists.tellAthena(conversationId, {
        key: handoff,
        task: row.title,
        text: report.text,
        outcome: report.failed || report.asks ? "blocked" : "done",
        handoff,
      });
  }

  /**
   * Grades a worker's finished answer against its tool calls. A first failure sends it back (`retry`); otherwise the
   * outcome goes on its open work row before the report settles it: good, ok when it needed the retry or changed files
   * without a check, failed when the retry still failed.
   */
  async grade(
    childId: number,
    text: string,
    retried: boolean,
  ): Promise<{ retry?: string; note?: string } | undefined> {
    // Read through the harness, not the child's Channel: this runs inside the reporter task, where opening one waits.
    const child = await this.env.harness.conversation(
      childId as ConversationId,
      context,
    );
    const runs =
      child === undefined
        ? undefined
        : await toolRuns(child).catch(() => undefined);
    if (runs === undefined) return undefined;
    // One that ran nothing and claims nothing is the answer to a question: there is nothing to check.
    const said =
      runs.length === 0 && gradeReport(text, runs).failures.length === 0
        ? undefined
        : await this.host.background.judge(
            childId,
            {
              about: aboutReport(text, runs),
              questions: REPORT_QUESTIONS,
            },
            { orBackground: true },
          );
    const grade = gradeReport(text, runs, said);
    const failed = grade.failures.length > 0;
    if (failed && !retried) return { retry: retryMessage(grade) };
    const outcome: WorkOutcome | undefined = failed
      ? "failed"
      : retried || grade.unchecked
        ? "ok"
        : undefined;
    if (outcome !== undefined)
      await this.store.update(async (state) => {
        const work = state.work ?? [];
        const row = work.find(
          (item) => item.conversationId === childId && !finished(item.state),
        );
        if (row === undefined) return state;
        return { ...state, work: putWork(work, { ...row, outcome }) };
      });
    return failed
      ? { note: `Core's check, after one retry: ${grade.failures.join(" ")}` }
      : undefined;
  }

  /** The model, thinking level and tokens of the conversation that did a piece of work. */
  async doneBy(
    id: number,
  ): Promise<Pick<WorkItem, "model" | "thinking" | "tokens">> {
    const stored = this.store.find(id);
    if (stored === undefined) return {};
    const ref = this.host.models.modelFor(this.store.state, stored);
    const thinking = stored.thinkingLevel ?? this.store.state.thinkingLevel;
    const spent = toUsage(
      await this.env.harness
        .snapshot(UsageDoc, id as ConversationId, context)
        .catch(() => undefined),
    );
    return {
      ...(ref === undefined ? {} : { model: `${ref.provider}/${ref.modelId}` }),
      ...(thinking === undefined ? {} : { thinking }),
      ...(spent === undefined ? {} : { tokens: spent.total.totalTokens }),
    };
  }
}
