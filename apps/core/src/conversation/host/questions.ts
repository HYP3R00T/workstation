// Questions for the owner: one record per waiting call, shared by every view (docs/designs/agents.md).
import {
  type AnswerAsk,
  type AskAnswer,
  type AskQuestion,
  type QuestionInfo,
  questionKey,
} from "@workstation/protocol";
import { studioTools } from "../../builtins/kernel.ts";
import type { ConversationId, TaskId } from "../../engine/durable.ts";
import { QUESTION_ANSWER_ENTRY } from "../../engine/mapping.ts";
import { envelope } from "../../provenance/envelope.ts";
import { given } from "../../shared/given.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { decisionMessage } from "../../tools/agent/decisions.ts";
import {
  AgentMessage,
  agentLive,
  MESSAGE_TASK,
} from "../../tools/agent/tasks.ts";
import {
  AskSignal,
  answerKey,
  type HeldBy,
  type HeldQuestion,
  heldId,
  type WorkerLink,
} from "../../tools/ask.ts";
import {
  answerSummary,
  checkAnswer,
  decisionText,
} from "../../tools/ask-check.ts";
import type { WaitingAsks } from "../channel.ts";
import {
  type StoredQuestion,
  titleOf,
  type WorkspaceState,
} from "../workspace.ts";
import { context, HostPart } from "./part.ts";
import { keepQuestions, projectAround } from "./question-view.ts";
import { answered } from "./recording.ts";

export class Questions extends HostPart {
  /** How each question being answered now was answered, by key, until its record says so. */
  readonly questionAnswers = new Map<
    string,
    NonNullable<QuestionInfo["resolution"]>
  >();
  /** Questions whose answer is being delivered now: a second answer meanwhile is refused. */
  readonly answering = new Set<string>();

  /** What a call waits on the owner for, by the question's key, until its record is stored. */
  readonly #asking = new Map<string, AskQuestion>();

  /** Before a call sleeps on the owner's answer to a hook or to its own tool: what the card says. */
  asks(id: number, callId: string, question: AskQuestion, by: HeldBy): void {
    this.#asking.set(
      questionKey({ conversationId: id, callId: heldId(callId, by) }),
      { ...question, cardOnly: true },
    );
  }

  /** The question that holds a call back. A tool runs after its hooks, so its own question is the newer one. */
  held(
    id: number,
    callId: string,
  ): { callId: string; question: AskQuestion } | undefined {
    for (const by of ["own", "hook"] as const) {
      const askId = heldId(callId, by);
      const key = questionKey({ conversationId: id, callId: askId });
      const stored = (this.store.state.questions ?? []).find(
        (item) => item.key === key,
      );
      if (stored !== undefined) this.#asking.delete(key);
      const question =
        stored === undefined
          ? this.#asking.get(key)
          : stored.resolution === undefined
            ? stored.question
            : undefined;
      if (question !== undefined) return { callId: askId, question };
    }
    return undefined;
  }

  questionsShown(state: WorkspaceState): { questions?: QuestionInfo[] } {
    const questions = (state.questions ?? []).flatMap((item) => {
      const info = this.#questionInfo(state, item);
      return info === undefined ? [] : [info];
    });
    return questions.length === 0 ? {} : { questions };
  }

  /** Keeps a channel open on every conversation that waits on a question, or had one waiting, so the index follows it. */
  watchQuestions(): void {
    const ids = new Set<number>();
    for (const [id, activity] of this.host.runs.activity)
      if (activity.waiting) ids.add(id);
    for (const question of this.store.state.questions ?? [])
      if (question.resolution === undefined) ids.add(question.conversationId);
    for (const id of ids) {
      if (this.host.channels.open.has(id)) continue;
      if (!this.store.state.conversations.some((item) => item.id === id))
        continue;
      void this.host.channels.channel(id).catch((error: unknown) =>
        this.env.log.warn("could not follow a conversation's questions", {
          error,
        }),
      );
    }
  }

  /** Brings the question records of conversation `id` in line with what it waits on now. */
  async syncQuestions(id: number, waiting: WaitingAsks): Promise<void> {
    const known = new Map(
      (this.store.state.questions ?? []).map((item) => [item.key, item]),
    );
    const fresh = waiting.asks.filter(
      (ask) =>
        !known.has(questionKey({ conversationId: id, callId: ask.callId })),
    );
    // A new question linked to a background agent names the worker conversation whose wait it answers.
    const links = new Map<string, StoredQuestion["worker"]>();
    for (const ask of fresh) {
      if (ask.agent === undefined) continue;
      const task = await this.env.harness.commit(
        (tx) => tx.task(ask.agent as TaskId),
        context,
      );
      const child = (task?.state as { checkpoint?: { child?: unknown } })
        ?.checkpoint?.child;
      if (
        task !== undefined &&
        Number(task.conversationId) === id &&
        typeof child === "number"
      )
        links.set(ask.callId, {
          conversationId: child,
          anchor: ask.agent,
        });
    }
    const handoff =
      fresh.length > 0
        ? await this.host.handoffs.currentHandoff(id)
        : undefined;
    await this.store.update(async (state) => {
      if (this.store.find(id, state) === undefined) return state;
      const now = Date.now();
      let changed = false;
      const questions = [...(state.questions ?? [])];
      for (const ask of waiting.asks) {
        const key = questionKey({ conversationId: id, callId: ask.callId });
        const index = questions.findIndex((item) => item.key === key);
        if (index >= 0) continue;
        const worker = links.get(ask.callId);
        questions.push({
          key,
          conversationId: id,
          callId: ask.callId,
          question: ask.question,
          askedAt: now,
          ...given({ worker, handoff }),
        });
        changed = true;
      }
      // A question whose call no longer sleeps was answered, or its run was stopped or replaced.
      for (const [index, item] of questions.entries()) {
        if (
          item.conversationId !== id ||
          item.resolution !== undefined ||
          item.detached === true ||
          waiting.sleeping.has(item.callId)
        )
          continue;
        const { savedAt: _savedAt, ...rest } = item;
        questions[index] = {
          ...rest,
          resolution: this.questionAnswers.get(item.key) ?? {
            outcome: "expired",
            at: now,
          },
        };
        this.questionAnswers.delete(item.key);
        changed = true;
      }
      if (!changed) return state;
      return {
        ...state,
        questions: keepQuestions(questions),
      };
    });
    const channel = await this.host.channels.open
      .get(id)
      ?.catch(() => undefined);
    if (channel !== undefined) this.host.channels.releaseChannel(id, channel);
  }

  /** A stored question as every view shows it. */
  #questionInfo(
    state: WorkspaceState,
    item: StoredQuestion,
  ): QuestionInfo | undefined {
    const asker = state.conversations.find(
      (conversation) => conversation.id === item.conversationId,
    );
    if (asker === undefined) return undefined;
    const project = projectAround(state, asker);
    const worker =
      item.worker === undefined
        ? undefined
        : state.conversations.find(
            (conversation) => conversation.id === item.worker?.conversationId,
          );
    const origin: QuestionInfo["origin"] =
      worker !== undefined
        ? { conversationId: worker.id, title: worker.title, kind: "worker" }
        : asker.coordinatorOf !== undefined
          ? {
              conversationId: asker.id,
              title: titleOf(asker),
              kind: "coordinator",
            }
          : asker.workerOf !== undefined
            ? { conversationId: asker.id, title: asker.title, kind: "worker" }
            : {
                conversationId: asker.id,
                title: asker.title,
                kind: "conversation",
              };
    const question =
      item.question.link?.conversationId !== undefined ||
      origin.kind !== "worker"
        ? item.question
        : {
            ...item.question,
            link: {
              ...item.question.link,
              conversationId: origin.conversationId,
              label: origin.title,
            },
          };
    return {
      key: item.key,
      conversationId: item.conversationId,
      callId: item.callId,
      title: item.question.title,
      question,
      ...(project === undefined
        ? {}
        : { projectId: project.id, projectName: project.name }),
      origin,
      ...given({ worker: item.worker, handoff: item.handoff }),
      ...(item.detached === true ? { detached: true } : {}),
      state:
        item.resolution !== undefined
          ? "resolved"
          : item.savedAt !== undefined
            ? "saved"
            : "pending",
      ...(item.resolution === undefined ? {} : { resolution: item.resolution }),
      askedAt: item.askedAt,
      ...(item.savedAt === undefined ? {} : { savedAt: item.savedAt }),
    };
  }

  /**
   * Keeps a coordinator's question for a waiting worker without the coordinator's call waiting on it: the coordinator
   * goes on, and `answer()` hands the decision to the worker. One open question per worker wait: a second card for the
   * same worker is refused, so one answer cannot resume it twice. A question stored before this (asked by a call that
   * still sleeps on it) keeps waiting the old way.
   */
  async holdQuestion(asked: {
    conversationId: number;
    callId: string;
    question: AskQuestion;
    link: WorkerLink;
  }): Promise<HeldQuestion> {
    const id = asked.conversationId;
    const key = questionKey({ conversationId: id, callId: asked.callId });
    const handoff = await this.host.handoffs.currentHandoff(id);
    return this.store.change<HeldQuestion>(async (state) => {
      const questions = state.questions ?? [];
      const known = questions.find((item) => item.key === key);
      if (known !== undefined)
        return {
          state,
          result: known.detached === true ? "held" : "waiting",
        };
      const open = questions.find(
        (item) =>
          item.conversationId === id &&
          item.resolution === undefined &&
          item.worker?.anchor === asked.link.anchor,
      );
      if (open !== undefined)
        return {
          state,
          result: {
            refused: `Background agent ${asked.link.anchor} already has a question waiting for the owner: "${open.question.title}". One decision answers its wait, so this one was not asked.`,
          },
        };
      if (!state.conversations.some((item) => item.id === id))
        return {
          state,
          result: { refused: "This conversation is gone." },
        };
      const stored: StoredQuestion = {
        key,
        conversationId: id,
        callId: asked.callId,
        question: asked.question,
        worker: {
          conversationId: asked.link.child,
          anchor: asked.link.anchor,
        },
        detached: true,
        askedAt: Date.now(),
        ...(handoff === undefined ? {} : { handoff }),
      };
      return {
        state: { ...state, questions: keepQuestions([...questions, stored]) },
        result: "held",
      };
    });
  }

  /** A held question whose worker stopped has nothing left to answer: it is settled as no longer waiting. */
  async expireOrphaned(live: ReadonlySet<number>): Promise<void> {
    const orphaned = (this.store.state.questions ?? []).filter(
      (item) =>
        item.detached === true &&
        item.resolution === undefined &&
        item.worker !== undefined &&
        !live.has(item.worker.anchor) &&
        !this.answering.has(item.key),
    );
    for (const item of orphaned)
      await this.#resolveQuestion(item.key, {
        outcome: "expired",
        at: Date.now(),
      });
  }

  /** Settles every open question as no longer waiting; returns how many there were. */
  async expireAll(): Promise<number> {
    const open = (this.store.state.questions ?? []).filter(
      (item) => item.resolution === undefined && !this.answering.has(item.key),
    );
    for (const item of open)
      await this.#resolveQuestion(item.key, {
        outcome: "expired",
        at: Date.now(),
      });
    return open.length;
  }

  /**
   * Answers a held question: hands the decision to the worker that waits on it, once, and tells the coordinator in a
   * passive notice. A rerun after a crash finds the delivery it already made and does not send it again.
   */
  async #answerHeld(record: StoredQuestion, request: AnswerAsk): Promise<void> {
    const problem = checkAnswer(record.question, request.answer);
    if (problem !== undefined) throw new WorkspaceError(400, problem);
    if (request.answer.outcome === "discuss")
      throw new WorkspaceError(
        400,
        "Answer the question on its card: this one has a worker waiting on it.",
      );
    const worker = record.worker;
    if (worker === undefined)
      throw new WorkspaceError(404, "No question is waiting for that answer.");
    const id = record.conversationId;
    const resolution: NonNullable<QuestionInfo["resolution"]> = {
      outcome: request.answer.outcome,
      label: answerSummary(record.question, request.answer).slice(0, 200),
      at: Date.now(),
    };
    const text = decisionText(record.question, request.answer);
    const channel = await this.host.channels.channel(id);
    let gone = false;
    await channel.conversation.commit(async (tx) => {
      const anchor = await tx.task(worker.anchor as TaskId);
      const sent = await tx.scanTasks(
        { conversationId: id as ConversationId, kind: MESSAGE_TASK },
        200,
      );
      if (
        sent.items.some(
          (task) =>
            (task.input as { decision?: string } | undefined)?.decision ===
            record.key,
        )
      )
        return undefined;
      if (!agentLive(anchor)) {
        gone = true;
        return undefined;
      }
      // The coordinator reads the decision on its next turn without one starting now.
      await channel.conversation.admit(tx, {
        type: "write",
        requestId: `question-answer:${record.key}`,
        entry: {
          kind: QUESTION_ANSWER_ENTRY,
          data: {
            text: `The owner answered "${record.question.title}": ${resolution.label ?? ""}. Core sent the decision to background agent ${worker.anchor}.`,
          },
          model: [
            {
              role: "user",
              content: envelope(
                {
                  source: { kind: "system", id: "question-answer" },
                  trust: "system",
                  wake: "notice",
                },
                `The owner answered the question you asked for background agent ${worker.anchor}. ${text}\nCore sent this decision to that agent; its report comes back to you.`,
              ),
              timestamp: Date.now(),
            },
          ],
        },
      });
      // After the notice: admitting reads tables, which a transaction cannot do after its first write.
      await tx.createTask(
        AgentMessage,
        decisionMessage(
          { anchor: worker.anchor, child: worker.conversationId },
          { conversationId: id, text },
          record.key,
        ),
        { ownership: { kind: "task", taskId: worker.anchor as TaskId } },
      );
      return undefined;
    }, context);
    if (gone) {
      await this.#resolveQuestion(record.key, {
        outcome: "expired",
        at: Date.now(),
      });
      throw new WorkspaceError(
        409,
        "That question is no longer waiting: its worker stopped.",
      );
    }
    answered(this.host, { ...record, ...request }, resolution);
    this.env.log.info(
      `answered held question ${record.callId} in conversation ${id}: ${request.answer.outcome}`,
    );
    await this.#resolveQuestion(record.key, resolution);
  }

  /** Puts what was typed into a secret's card where the card said, and gives back an answer without it. */
  async #keepSecret(
    { secret }: AskQuestion,
    { outcome, value }: AskAnswer,
  ): Promise<AskAnswer> {
    if (outcome !== "answered") return { outcome };
    if (secret === undefined || typeof value !== "string" || value === "")
      throw new WorkspaceError(400, "Type the secret first.");
    if (secret.studioId !== undefined)
      await studioTools.host?.set(secret.studioId, { [secret.name]: value });
    else await this.env.secrets?.set(secret.name, value, secret.projectId);
    return { outcome, value: true };
  }

  /** Delivers the owner's reply to a question the agent is waiting on; the call wakes and the answer goes on. */
  async answer(id: number, request: AnswerAsk): Promise<void> {
    const key = questionKey({ conversationId: id, callId: request.callId });
    const record = (this.store.state.questions ?? []).find(
      (item) => item.key === key,
    );
    // A card left open elsewhere cannot answer again: the record says the question is settled.
    if (record?.resolution !== undefined)
      throw new WorkspaceError(
        409,
        record.resolution.outcome === "answered" ||
          record.resolution.outcome === "declined"
          ? "That question was already answered."
          : "That question is no longer waiting.",
      );
    if (this.answering.has(key))
      throw new WorkspaceError(409, "That question is being answered now.");
    this.answering.add(key);
    try {
      if (record?.detached === true) {
        await this.#answerHeld(record, request);
        return;
      }
      const channel = await this.host.channels.channel(id);
      const waiting = channel.waitingAsk(request.callId);
      if (waiting === undefined)
        throw new WorkspaceError(
          404,
          "No question is waiting for that answer.",
        );
      const given =
        waiting.question.kind === "secret"
          ? await this.#keepSecret(waiting.question, request.answer)
          : request.answer;
      const problem = checkAnswer(waiting.question, given);
      if (problem !== undefined) throw new WorkspaceError(400, problem);
      const { outcome, value, note } = given;
      const resolution: NonNullable<QuestionInfo["resolution"]> = {
        outcome,
        label: answerSummary(waiting.question, given).slice(0, 200),
        at: Date.now(),
      };
      this.questionAnswers.set(key, resolution);
      const result = await this.env.harness.signal(
        waiting.taskId,
        AskSignal,
        answerKey(request.callId),
        {
          outcome,
          ...(value === undefined ? {} : { value }),
          ...(note === undefined || note.trim() === "" ? {} : { note }),
        },
        context,
      );
      if (result !== "delivered") {
        this.questionAnswers.delete(key);
        if (result === "duplicate" || result === "closed")
          throw new WorkspaceError(
            409,
            "That question was already answered or stopped.",
          );
        throw new WorkspaceError(400, `The answer was not taken (${result}).`);
      }
      answered(
        this.host,
        { conversationId: id, ...waiting, ...request },
        resolution,
      );
      this.env.log.info(
        `answered question ${request.callId} in conversation ${id}: ${outcome}`,
      );
      await this.#resolveQuestion(key, resolution);
    } finally {
      this.answering.delete(key);
    }
  }

  /**
   * Sets one waiting question aside for later (true) or brings it back (false). Nothing reaches the waiting work: it
   * stays asleep until an answer comes.
   */
  saveQuestion(id: number, callId: string, saved: boolean): Promise<void> {
    const key = questionKey({ conversationId: id, callId });
    return this.store.update(async (state) => {
      this.store.stored(state, id);
      const found = (state.questions ?? []).find((item) => item.key === key);
      if (found === undefined)
        throw new WorkspaceError(404, "No such question.");
      if (found.resolution !== undefined)
        throw new WorkspaceError(409, "That question is no longer waiting.");
      if ((found.savedAt !== undefined) === saved) return state;
      const { savedAt: _savedAt, ...rest } = found;
      const next: StoredQuestion = saved
        ? { ...rest, savedAt: Date.now() }
        : rest;
      return {
        ...state,
        questions: (state.questions ?? []).map((item) =>
          item.key === key ? next : item,
        ),
      };
    });
  }

  /** The waiting questions of conversation `id`, as stored. */
  waitingQuestions(state: WorkspaceState, id: number): StoredQuestion[] {
    return (state.questions ?? []).filter(
      (item) => item.conversationId === id && item.resolution === undefined,
    );
  }

  /** Records how a question was answered, so every view shows it resolved at once. */
  #resolveQuestion(
    key: string,
    resolution: NonNullable<QuestionInfo["resolution"]>,
  ): Promise<void> {
    return this.store.update(async (state) => {
      const found = (state.questions ?? []).find((item) => item.key === key);
      if (found === undefined || found.resolution !== undefined) return state;
      const { savedAt: _savedAt, ...rest } = found;
      return {
        ...state,
        questions: keepQuestions(
          (state.questions ?? []).map((item) =>
            item.key === key ? { ...rest, resolution } : item,
          ),
        ),
      };
    });
  }
}
