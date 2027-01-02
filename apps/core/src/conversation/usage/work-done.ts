// What the Activity page shows of finished work. Answers are rows of numbers (base/storage/answers.ts), and stay so: their
// titles and last words come from the workspace and the activity log, and what they ran from the record.
import {
  type ActivityEvent,
  claudeAccountKey,
  type LiveWork,
  type UsageDay,
  type WorkAnswer,
  type WorkAnswers,
  type WorkApart,
  type WorkAsker,
  type WorkFilter,
  type WorkInside,
  type WorkPage,
  type WorkSteps,
} from "@workstation/protocol";
import { ANCHOR_TASK } from "../../agent/tools/agent/tasks.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { type AnswerLine, accountless } from "../../base/storage/answers.ts";
import { BESIDE } from "../../base/storage/run-record.ts";
import { CLAUDE_CODE } from "../../models/claude-code/models.ts";
import type { ConversationId } from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";
import { projectOf, titleOf } from "../workspace/workspace.ts";
import { askedBy } from "./spending.ts";
import { type Answered, insideOf } from "./work-inside.ts";
import {
  beginOf,
  dayStart,
  type Known,
  NO_PROJECT,
  type Piece,
  pageOf,
  readFrom,
  spentIn,
} from "./work-sums.ts";

/** How far the log's time of an answer may be after its row's. */
const LATE = 5000;
/** How many of a conversation's newest entries tell who asked for what runs there. */
const ENTRIES = 100;
/** How far up it looks for the conversation that a helper works for. */
const MOST_PARENTS = 5;
const DAYS = 366;

/** An answer with its words, as far as they are kept. */
type Done = Answered & { line: AnswerLine };

const ASKERS: Record<string, WorkAsker> = {
  owner: "you",
  schedule: "schedule",
  studio: "studio",
  system: "workstation",
  preview: "workstation",
};

const startOf = ({ date }: UsageDay) => new Date(`${date}T00:00`).getTime();

export class WorkDone extends HostPart {
  /** Tokens by day from before answers were written down. Core sets it. */
  days: (count: number) => Promise<UsageDay[]> = () => Promise.resolve([]);
  /** Who asked for what runs in each conversation, since when. */
  readonly #askers = new Map<
    number,
    { since: number | undefined; by: WorkAsker | undefined }
  >();

  async page(filter: WorkFilter, now = Date.now()): Promise<WorkPage> {
    const { pieces, known } = await this.#read(filter, now);
    return {
      ...pageOf(pieces, filter, known, now),
      apart: this.apart({ ...filter, count: 1 }, now).lines.length > 0,
    };
  }

  async answers(filter: WorkFilter, now = Date.now()): Promise<WorkAnswers> {
    const { done } = await this.#period(filter, now);
    const found = done.filter(
      (item) =>
        spentIn(item, filter) !== undefined &&
        (filter.schedule === undefined || item.schedule === filter.schedule),
    );
    return {
      answers: found.slice(0, filter.count).map((item) => this.#shown(item)),
      left: Math.max(0, found.length - filter.count),
    };
  }

  /** What the group with `key` is made of. */
  async inside(filter: WorkFilter, now = Date.now()): Promise<WorkInside> {
    const { done, days } = await this.#period(filter, now);
    return insideOf(
      done,
      days,
      filter,
      (id) => this.store.find(id) !== undefined,
    );
  }

  /** What is in the period, without what came before it. */
  async #period(filter: WorkFilter, now: number) {
    const { pieces, done, known } = await this.#read(filter, now);
    const from =
      filter.period === "all"
        ? 0
        : beginOf(filter.period, now, Math.min(known.tokens, known.answers));
    return {
      done: done.filter(({ at }) => at >= from),
      days: pieces.filter(
        ({ at, answer }) => answer === undefined && at >= from,
      ),
    };
  }

  /** What one answer ran. One from before answers were written down has the id of its line in the log, below zero. */
  steps(id: number, count: number): WorkSteps {
    const line =
      id < 0
        ? this.#older(Number.MAX_SAFE_INTEGER).find((item) => item.id === id)
        : this.env.record.answers.one(id);
    if (line === undefined)
      throw new WorkspaceError(404, "That answer is no longer kept.");
    return this.env.record.during(
      line.conversation,
      line.at - (line.ms ?? 0) - BESIDE,
      line.at,
      count,
    );
  }

  /** What ran outside every finished answer. Who asked and which model is not known of it. */
  apart(filter: WorkFilter, now = Date.now()): WorkApart {
    const { project, by, count } = filter;
    if (
      filter.model !== undefined ||
      filter.account !== undefined ||
      (by !== undefined && by !== "you")
    )
      return { lines: [], more: false };
    const from = filter.from ?? beginOf(filter.period, now, 0);
    const to = filter.to ?? Number.MAX_SAFE_INTEGER;
    const query = filter.q?.trim() || undefined;
    const failed = filter.failed !== undefined;
    const { state } = this.store;
    const inProject = (id: number) =>
      (projectOf(state, this.store.find(id)).project?.id ?? NO_PROJECT) ===
      project;
    const record = this.env.record.apart({
      ...{ from, to, count, query, failed, agreed: by === "you" },
      in:
        project === undefined
          ? undefined
          : state.conversations.map(({ id }) => id).filter(inProject),
    });
    const events = (by === undefined ? this.#events() : []).filter(
      (event) =>
        event.kind !== "answer" &&
        event.kind !== "started" &&
        event.at >= from &&
        event.at < to &&
        (!failed || event.outcome === "failed" || event.kind === "memory") &&
        (project === undefined ||
          (event.conversationId !== undefined &&
            inProject(event.conversationId))) &&
        (query === undefined || says(query, event.title, event.text)),
    );
    const lines = [
      ...record.entries.map((entry) => ({ at: entry.at, entry })),
      ...events.map((event) => ({ at: event.at, event })),
    ].sort((a, b) => b.at - a.at);
    return {
      lines: lines.slice(0, count),
      more: record.more || lines.length > count,
    };
  }

  /** What is at work now: who asked for it, and since when and for how much where Core saw it begin. */
  async live(): Promise<LiveWork> {
    const { runs, answerLog } = this.host;
    const ids = [...new Set(runs.tasks.map((task) => task.conversationId))];
    for (const id of this.#askers.keys())
      if (!ids.includes(id)) this.#askers.delete(id);
    const found = await Promise.all(
      ids.map(async (id) => {
        const began = runs.activity.get(id)?.since;
        const own = runs.busy.has(id);
        const spent =
          own && answerLog.saw(id) ? await answerLog.spentBy(id) : undefined;
        const model = spent?.models.length === 1 ? spent.models[0] : undefined;
        // A free conversation has only what it left running. An agent's own task is as old as the agent, not its work.
        const left = runs.tasks.filter(
          (task) => task.conversationId === id && task.kind !== ANCHOR_TASK,
        );
        return [
          String(id),
          given({
            by: await this.#askerNow(id, began),
            tokens: spent?.tokens || undefined,
            model,
            account:
              model === undefined ? undefined : this.#accountNow(id, model),
            since: own
              ? answerLog.saw(id)
                ? began
                : undefined
              : left.length > 0 && left.every((task) => runs.sawBegin(task.id))
                ? Math.min(...left.map(({ since = Date.now() }) => since))
                : undefined,
          }),
        ] as const;
      }),
    );
    return Object.fromEntries(found);
  }

  /** The account that answers in a conversation at work, where it is known. */
  #accountNow(id: number, model: string): string | undefined {
    const [provider] = model.split("/", 1);
    if (provider !== CLAUDE_CODE) return provider;
    const account = this.env.claude?.code.saved.of(id)?.account;
    return account === undefined ? undefined : claudeAccountKey(account);
  }

  async #askerNow(
    id: number,
    since: number | undefined,
  ): Promise<WorkAsker | undefined> {
    const had = this.#askers.get(id);
    if (had !== undefined && had.since === since) return had.by;
    const kind = await this.env.harness
      .commit(
        (tx) =>
          tx.scanEntries(
            { conversationId: id as ConversationId, order: "descending" },
            ENTRIES,
          ),
        context,
      )
      .then(({ items }) => askedBy(items).source?.kind)
      .catch(() => undefined);
    const by = this.#asker(kind, this.#starter(id, undefined));
    // Not read yet: it is asked again next time.
    if (by !== undefined) this.#askers.set(id, { since, by });
    return by;
  }

  #starter(id: number, parent: number | undefined): number | undefined {
    const stored = this.store.find(id);
    return stored?.workerOf ?? stored?.delegatedBy ?? parent;
  }

  /** Who asked, from the kind of sender and, for an agent, the conversation that started this one. */
  #asker(
    kind: string | undefined,
    starter: number | undefined,
  ): WorkAsker | undefined {
    if (kind === undefined) return undefined;
    if (kind !== "agent") return ASKERS[kind];
    if (starter === undefined) return "agent";
    if (starter === this.store.coordinatorId) return "athena";
    return this.store.find(starter)?.coordinatorOf === undefined
      ? "agent"
      : "lead";
  }

  #events(): ActivityEvent[] {
    return this.host.answerLog.activity?.list(Number.MAX_SAFE_INTEGER) ?? [];
  }

  /** The log's answers from before rows were written, as rows without what they do not know. */
  #older(before: number): AnswerLine[] {
    const { answers } = this.env.record;
    const { state } = this.store;
    return this.#events().flatMap((event) => {
      const { conversationId: id, at, ms, model, tokens = 0 } = event;
      if (event.kind !== "answer" || id === undefined) return [];
      if (at >= Math.min(before, answers.since)) return [];
      const { project } = projectOf(state, this.store.find(id));
      const known = answers.known(id);
      return [
        {
          id: -event.id,
          ...{ at, tokens, conversation: id, role: "plain" as const },
          outcome: event.outcome ?? "answered",
          tools: {},
          project: project?.id ?? known?.project,
          projectName: project?.name ?? known?.projectName,
          parts: model === undefined ? [] : [accountless(model, tokens)],
          ...(ms === undefined ? {} : { ms }),
        },
      ];
    });
  }

  /** Everything of the time a filter needs: answers, and before those the days that are known. */
  async #read(
    filter: WorkFilter,
    now: number,
  ): Promise<{ pieces: Piece[]; done: Done[]; known: Known }> {
    const { answers } = this.env.record;
    const days = await this.days(DAYS);
    const first = days.find((day) => day.tokens !== undefined);
    const known = {
      answers: answers.since,
      tokens: Math.min(
        answers.since,
        first === undefined ? answers.since : startOf(first),
      ),
    };
    const from = readFrom(filter.period, now, known.tokens);
    const lines = [
      ...answers.between(from, Number.MAX_SAFE_INTEGER),
      ...this.#older(now).filter(({ at }) => at >= from),
    ];
    const done = scheduled(
      this.#withWords(lines, filter.q?.trim() ?? "", from),
    );
    const last = dayStart(answers.since);
    return {
      known,
      done,
      pieces: [
        ...done,
        ...days
          .filter((day) => day.tokens !== undefined)
          .filter((day) => startOf(day) >= from && startOf(day) <= last)
          .map((day) => earlier(day, done))
          .filter(({ tokens }) => tokens > 0),
      ],
    };
  }

  #withWords(lines: readonly AnswerLine[], q: string, from: number): Done[] {
    const { state } = this.store;
    const said = new Map<number, ActivityEvent[]>();
    for (const event of this.#events()) {
      if (event.kind !== "answer" || event.conversationId === undefined)
        continue;
      const had = said.get(event.conversationId);
      if (had === undefined) said.set(event.conversationId, [event]);
      else had.push(event);
    }
    const ran = new Map<number, number[]>();
    if (q !== "")
      for (const { conversation, at } of this.env.record.places(
        q,
        from,
        Number.MAX_SAFE_INTEGER,
      ))
        ran.set(conversation, [...(ran.get(conversation) ?? []), at]);
    const parents = new Map(
      lines.map((line) => [line.conversation, line.parent]),
    );
    const names = new Map(state.projects.map(({ id, name }) => [id, name]));
    return lines.map((line) => {
      const { id, at, ms = 0, conversation, project, parts, tokens } = line;
      const begun = at - ms - BESIDE;
      const event = said
        .get(conversation)
        ?.filter((item) =>
          id < 0 ? item.id === -id : item.at <= at + LATE && item.at >= begun,
        )
        // The next answer may have ended within that time too.
        .sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
      // A helper has no name in the lists: it goes with the conversation it worked for.
      let shown = conversation;
      for (let up = 0; line.role === "helper" && up < MOST_PARENTS; up++) {
        const parent = parents.get(shown);
        if (parent === undefined || this.store.find(shown) !== undefined) break;
        shown = parent;
      }
      const stored = this.store.find(shown);
      const title =
        stored === undefined
          ? (event?.title ?? said.get(shown)?.[0]?.title)
          : titleOf(stored);
      const projectName =
        project === undefined
          ? undefined
          : (names.get(project) ?? line.projectName);
      const text = event?.text ?? line.failure?.replaceAll("_", " ");
      return {
        ...{ at, line, text, parts, tokens },
        ...{ ms: line.ms, outcome: line.outcome, schedule: line.schedule },
        answer: {
          ...{ conversation: shown, title, project, projectName },
          by: this.#asker(line.asked, this.#starter(conversation, line.parent)),
          failed: line.outcome === "failed",
          found:
            q === "" ||
            says(q, title, projectName, text) ||
            (ran
              .get(conversation)
              ?.some((time) => time >= begun && time <= at) ??
              false),
        },
      };
    });
  }

  #shown({ line, answer, text, tokens, parts }: Done): WorkAnswer {
    const { id, at, ms, outcome, role, tools } = line;
    const { conversation, title, project, projectName, by } = answer;
    const all = Object.values(tools);
    return {
      ...{ id, at, outcome, tokens, conversationId: conversation },
      open: this.store.find(conversation) !== undefined,
      ran: parts,
      steps: all.reduce((sum, { calls }) => sum + calls, 0),
      failedSteps: all.reduce((sum, { failed }) => sum + failed, 0),
      ...given({
        ...{ ms, title, project, projectName, by, text },
        helper: role === "helper" ? (true as const) : undefined,
      }),
    };
  }
}

/** Whether these texts have every word searched for between them. */
function says(q: string, ...texts: (string | undefined)[]): boolean {
  const all = texts.join(" ").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word));
}

/** What a day spent beyond its answers that are known. */
function earlier(day: UsageDay, done: readonly Done[]): Piece {
  const at = startOf(day);
  const next = dayStart(at, 1);
  const left: Record<string, number> = {};
  for (const [model, usage] of Object.entries(day.models ?? {})) {
    const key = accountless(model, 0).model;
    left[key] = (left[key] ?? 0) + usage.totalTokens;
  }
  const named = Object.values(left).reduce((sum, tokens) => sum + tokens, 0);
  left[""] = Math.max(0, (day.tokens ?? 0) - named);
  for (const piece of done) {
    if (piece.at < at || piece.at >= next) continue;
    for (const { model, tokens } of piece.parts) {
      const from = (left[model] ?? 0) > 0 ? model : "";
      left[from] = Math.max(0, (left[from] ?? 0) - tokens);
    }
  }
  const parts = Object.entries(left)
    .filter(([, tokens]) => tokens > 0)
    .map(([model, tokens]) => accountless(model, tokens));
  return {
    at,
    parts,
    tokens: parts.reduce((sum, { tokens }) => sum + tokens, 0),
  };
}

/**
 * Older runs of a schedule do not name it. Where only one is known to run in their conversation, they are its runs too,
 * so that it has one row and not two.
 */
export function scheduled<T extends Pick<Answered, "answer" | "schedule">>(
  done: readonly T[],
): T[] {
  const known = new Map<number, Set<string>>();
  for (const { answer, schedule } of done)
    if (schedule !== undefined)
      known.set(
        answer.conversation,
        (known.get(answer.conversation) ?? new Set()).add(schedule),
      );
  return done.map((item) => {
    const [only, ...others] = known.get(item.answer.conversation) ?? [];
    return item.schedule === undefined &&
      item.answer.by === "schedule" &&
      others.length === 0
      ? { ...item, schedule: only }
      : item;
  });
}
