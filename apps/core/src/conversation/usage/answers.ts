// Writes down each answer as a row of numbers and names (base/storage/answers.ts), and counts what Claude Code's helpers spent
// in it. All of it happens after the answer has ended, but for noting which instructions it starts with.
import type { MessageSource, Usage } from "@workstation/protocol";
import { AGENT_TOOL } from "../../agent/tools/agent/tool.ts";
import { given } from "../../base/shared/given.ts";
import type { AnswerPart, AnswerRow } from "../../base/storage/answers.ts";
import { CODE, nameOf, packageIn } from "../../base/storage/app.ts";
import { textHash } from "../../base/storage/history.ts";
import { helpersSpent } from "../../models/claude-code/helpers/helper-usage.ts";
import { plainSkill } from "../../models/claude-code/own-things/own-skills.ts";
import { OTHER_STEP } from "../../models/claude-code/session/names.ts";
import {
  type ConversationId,
  type EntryRecord,
  recordUsage,
} from "../../models/engine/durable.ts";
import {
  addUsage,
  subtractUsage,
  ZERO_USAGE,
} from "../../models/engine/mapping.ts";
import { notesPath } from "../changes/history.ts";
import { context, HostPart } from "../host/part.ts";
import { projectOf, type StoredConversation } from "../workspace/workspace.ts";
import { ranOn } from "./ran-on.ts";
import { askedBy } from "./spending.ts";

/** Core sees a moment late that an answer began. */
const SLACK_MS = 500;
const PAGE = 100;
/** How far back it looks for an answer's start: 2,000 entries. */
const MOST_PAGES = 20;
/** How far up it looks for the conversation a helper works for. */
const MOST_PARENTS = 5;

type Ran = { parts: AnswerPart[]; texts: [path: string, text: string][] };
type Spent = { total: Usage; models: Record<string, Usage> };

const running = packageIn(CODE);
/** The Workstation that runs: a release's version, a commit, or the source itself. */
const VERSION = running === undefined ? "source" : nameOf(running);

/** What each model spent since `before`. */
function growth(
  now: Readonly<Record<string, Usage>>,
  before: Readonly<Record<string, Usage>>,
): Record<string, Usage> {
  const out: Record<string, Usage> = {};
  for (const [model, usage] of Object.entries(now)) {
    const more = subtractUsage(usage, before[model] ?? ZERO_USAGE);
    if (more.totalTokens > 0 || more.cost > 0) out[model] = more;
  }
  return out;
}

/** What an answer did, from its entries: only counts and names. Those of before `since`, or up to `seen`, belong to an earlier one. */
function didIn(
  entries: readonly EntryRecord[],
  since: number,
  seen = 0,
): Pick<AnswerRow, "entries" | "steps" | "tools" | "skills" | "agents"> {
  let steps = 0;
  let first: number | undefined;
  let last: number | undefined;
  const tools: AnswerRow["tools"] = {};
  const skills = new Set<string>();
  const agents = new Set<string>();
  for (const entry of entries)
    for (const message of entry.model ?? []) {
      const id = Number(entry.id);
      if (message.timestamp < since || id <= seen) continue;
      first = Math.min(first ?? id, id);
      last = Math.max(last ?? id, id);
      if (message.role === "assistant") {
        steps++;
        for (const part of message.content) {
          if (part.type !== "toolCall") continue;
          const args = part.arguments as {
            path?: unknown;
            agent?: unknown;
            tool?: unknown;
            input?: { skill?: unknown };
          };
          const tool = tools[part.name] ?? { calls: 0, failed: 0 };
          tools[part.name] = { ...tool, calls: tool.calls + 1 };
          const skill =
            part.name === "read"
              ? /([^/]+)\/SKILL\.md$/.exec(String(args.path ?? ""))?.[1]
              : part.name === OTHER_STEP && args.tool === "Skill"
                ? args.input?.skill
                : undefined;
          if (typeof skill === "string") skills.add(plainSkill(skill));
          if (part.name === AGENT_TOOL && typeof args.agent === "string")
            agents.add(args.agent);
        }
      } else if (message.role === "toolResult" && message.isError) {
        const tool = tools[message.toolName] ?? { calls: 0, failed: 0 };
        tools[message.toolName] = { ...tool, failed: tool.failed + 1 };
      }
    }
  const names = (set: Set<string>) =>
    set.size === 0 ? undefined : [...set].sort();
  return {
    steps,
    tools,
    ...given({
      entries:
        first === undefined || last === undefined
          ? undefined
          : ([first, last] as [number, number]),
      skills: names(skills),
      agents: names(agents),
    }),
  };
}

export class Answers extends HostPart {
  /** The instructions each conversation's next or running answer has. */
  readonly #ran = new Map<number, Ran>();
  /** The last entry of each conversation's last answer: the next may begin within a moment. */
  readonly #seen = new Map<number, number>();
  /** Told how many tokens helpers inside Claude Code spent, and in which conversation. */
  onHelpers: (tokens: number, conversation: number) => void = () => {};

  /** An answer is about to begin in this conversation: notes what it is told. */
  begins(stored: StoredConversation): void {
    try {
      this.#ran.set(stored.id, this.#told(stored));
    } catch (error) {
      this.env.log.warn("could not note an answer's instructions", { error });
    }
  }

  #told(stored: StoredConversation): Ran {
    const { state } = this.store;
    const { project } = projectOf(state, stored);
    const ran: Ran = { parts: [], texts: [] };
    const add = (part: string, text: string, path?: string) => {
      if (text.trim() === "") return;
      const clean = path === undefined ? text : this.host.history.clean(text);
      ran.parts.push({ part, hash: textHash(clean), size: text.length });
      if (path !== undefined) ran.texts.push([path, clean]);
    };
    for (const layer of this.host.instructions.layersOf(state, stored)) {
      const { level, text } = layer;
      const part =
        level === "profile" || level === "section"
          ? `${level}-${(level === "section" ? layer.id : layer.name) ?? ""}`
          : level;
      const name = part.toLowerCase().replace(/[^\w-]+/g, "-");
      // Where it is, what it was asked to be and the state of things are the conversation's own: only their size counts.
      const own = ["place", "conversation", "state"].includes(level);
      const shared = level === "workstation" || level === "personal";
      add(
        name,
        text,
        own
          ? undefined
          : `instructions/${shared || project === undefined ? "" : `projects/${project.id}/`}${name}.md`,
      );
    }
    const scope =
      stored.id === this.store.coordinatorId ? "global" : project?.id;
    if (scope !== undefined)
      add("notes", this.host.history.notesOf(scope), notesPath(scope));
    return ran;
  }

  /** Which project each conversation is in, so that it is known once one is deleted. */
  know(): void {
    const { state } = this.store;
    this.env.record.answers.know(
      state.conversations.map((stored) => {
        const { project } = projectOf(state, stored);
        return {
          conversation: stored.id,
          ...given({ project: project?.id, projectName: project?.name }),
        };
      }),
    );
  }

  /** Adds what helpers inside Claude Code spent to what the conversation did, by model. Returns what was new. */
  async countHelpers(id: number): Promise<Record<string, Usage>> {
    const { answers } = this.env.record;
    const transcript = this.env.claude?.code.transcriptOf(id);
    if (transcript === undefined) return {};
    const files = await helpersSpent(
      transcript,
      answers.helpersFrom,
      (path) => answers.helper(path)?.size,
    );
    const added: Record<string, Usage> = {};
    for (const { path, models } of files)
      for (const [model, more] of Object.entries(
        growth(models, answers.helper(path)?.models ?? {}),
      ))
        added[model] = addUsage(added[model] ?? ZERO_USAGE, more);
    if (Object.keys(added).length > 0)
      await this.env.harness.commit(async (tx) => {
        for (const [model, { cost, ...tokens }] of Object.entries(added))
          await recordUsage(tx, id as ConversationId, "models", model, {
            ...tokens,
            cost: {
              ...{ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              total: cost,
            },
          });
      }, context);
    answers.counted(files);
    const tokens = Object.values(added).reduce(
      (sum, usage) => sum + usage.totalTokens,
      0,
    );
    if (tokens > 0) this.onHelpers(tokens, id);
    return added;
  }

  /** Writes down an answer that ended. */
  async ended(
    id: number,
    answer: {
      since: number | undefined;
      failure: string | undefined;
      before: Spent;
      now: Spent;
      helpers: Record<string, Usage>;
    },
  ): Promise<void> {
    const ran = this.#ran.get(id);
    this.#ran.delete(id);
    const { since, failure, before, now, helpers } = answer;
    const at = Date.now();
    const { state } = this.store;
    const stored = this.store.find(id);
    const parent = stored?.workerOf ?? (await this.#startedBy(id));
    const { project } = projectOf(
      state,
      stored ?? (await this.#listedAbove(parent)),
    );
    const from = (since ?? at) - SLACK_MS;
    const { entries, source } = await this.#read(id, from);
    const seen = this.#seen.get(id);
    const did = didIn(entries, from, seen);
    if (did.entries !== undefined) this.#seen.set(id, did.entries[1]);
    const spent = subtractUsage(now.total, before.total);
    // Nothing was asked of a model.
    if (did.steps === 0 && spent.totalTokens === 0 && failure === undefined)
      return;
    const config =
      stored === undefined
        ? undefined
        : {
            model: this.host.models.modelFor(state, stored),
            thinking:
              stored.thinkingLevel ??
              this.host.models.defaults(state).thinkingLevel,
          };
    const models = growth(now.models, before.models);
    const [first] = Object.keys(models);
    this.env.record.answers.add({
      at,
      conversation: id,
      role:
        stored === undefined
          ? "helper"
          : id === this.store.coordinatorId
            ? "athena"
            : stored.coordinatorOf !== undefined
              ? "coordinator"
              : stored.workerOf !== undefined
                ? "worker"
                : "plain",
      version: VERSION,
      outcome:
        failure === undefined
          ? "answered"
          : failure === "aborted"
            ? "stopped"
            : "failed",
      spent,
      models,
      accounts: ranOn(models, entries, from, seen),
      ...did,
      ...given({
        ms: since === undefined ? undefined : at - since,
        project: project?.id,
        projectName: project?.name,
        parent,
        asked: source?.kind,
        schedule: source?.kind === "schedule" ? source.id : undefined,
        agent: stored?.agent,
        model:
          config?.model === undefined
            ? first
            : `${config.model.provider}/${config.model.modelId}`,
        thinking: config?.thinking,
        failure: failure === "aborted" ? undefined : failure,
        helpers: Object.keys(helpers).length === 0 ? undefined : helpers,
        instructions: ran?.parts,
      }),
    });
    this.know();
    for (const [path, text] of ran?.texts ?? [])
      this.host.history.ran(path, text);
    this.host.history.look();
  }

  /** The newest entries, back to where the answer began, and who asked for it. */
  async #read(
    id: number,
    since: number,
  ): Promise<{ entries: EntryRecord[]; source: MessageSource | undefined }> {
    return this.env.harness.commit(async (tx) => {
      const query = {
        conversationId: id as ConversationId,
        order: "descending" as const,
      };
      const entries: EntryRecord[] = [];
      let page = await tx.scanEntries(query, PAGE);
      for (let pages = 1; ; pages++) {
        entries.push(...page.items);
        const { source, whole } = askedBy(entries);
        const reached =
          (entries.at(-1)?.model?.[0]?.timestamp ?? since) < since;
        if (
          (whole && reached) ||
          page.next === undefined ||
          pages >= MOST_PAGES
        )
          return { entries, source };
        page = await tx.scanEntries(query, PAGE, page.next);
      }
    }, context);
  }

  async #startedBy(id: number): Promise<number | undefined> {
    const record = await this.env.harness.commit(
      (tx) => tx.conversation(id as ConversationId),
      context,
    );
    const parent = record?.owner?.conversationId;
    return parent === undefined ? undefined : Number(parent);
  }

  /** The nearest conversation above a helper that has a place in the workspace. */
  async #listedAbove(
    id: number | undefined,
  ): Promise<StoredConversation | undefined> {
    let at = id;
    for (let up = 0; at !== undefined && up < MOST_PARENTS; up++) {
      const stored = this.store.find(at);
      if (stored !== undefined) return stored;
      at = await this.#startedBy(at);
    }
    return undefined;
  }
}
