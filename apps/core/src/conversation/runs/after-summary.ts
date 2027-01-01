// What an agent needs again once its older messages became a summary: the skills it follows, the files it worked on, and
// what still runs. All from what Core has stored, not from the model that wrote the summary. It is one part of the
// prompt that stands until the next summary, which puts a new one in its place. A handover from a program that sums up
// by itself is a summary too (change-program.ts), and gets the same. Such a program is given it in its own session, when
// it sums up and when a new session of its begins with a short account, without what it brings back itself.
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { skillText } from "../../agent/skills/skills.ts";
import { agentsOf } from "../../agent/tools/agent/tend.ts";
import type { FoundSkill } from "../../base/shared/found-skill.ts";
import type { Message } from "../../models/engine/ai.ts";
import {
  type ConversationId,
  defineExtension,
  type EntryRecord,
  type PromptInput,
} from "../../models/engine/durable.ts";
import { programOf, skillRun } from "../../models/programs/programs.ts";
import { context, HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";

const KEY = "after_summary";

/** In tokens: the most of one skill, and of all together. A small window gives less. */
const MOST_EACH = 5_000;
const MOST_TOGETHER = 25_000;
/** The part of a model's window they may fill. */
const SHARE = 1 / 8;
const CHARS = 4;
/** Less than this of a skill is no use. */
const LEAST_CHARS = 2_000;

const MOST_FILES = 15;
/** How far back it looks: a page is this many entries. */
const PAGE = 200;
const PAGES = 10;

/** The skills' texts as they fit, in order, each cut at its end. */
export function asTheyFit(
  skills: readonly { name: string; path: string; text: string }[],
  window = Number.POSITIVE_INFINITY,
): string[] {
  const together = Math.min(MOST_TOGETHER, window * SHARE);
  const each = Math.min(MOST_EACH, together / 2) * CHARS;
  let left = together * CHARS;
  return skills.map(({ name, path, text }) => {
    const most = Math.floor(Math.min(each, left));
    if (text.length <= most) {
      left -= text.length;
      return text;
    }
    if (most < LEAST_CHARS)
      return `The skill ${name} was in use too. Read ${path} before you go on with it.`;
    left -= most;
    return `${text.slice(0, most)}\n[Cut here. Read the rest in ${path}.]\n</skill>`;
  });
}

type Step = { tool: string; args: Record<string, unknown>; at: number };
type Seen = { skills: FoundSkill[]; steps: Step[] };

/** The skills that were in use in these messages and the steps taken, newest first. */
function seenIn(
  newestFirst: readonly Message[],
  skills: readonly FoundSkill[],
  pathOf: (path: string) => string,
): Seen {
  const used = new Set<FoundSkill>();
  const steps: Step[] = [];
  const use = (is: (skill: FoundSkill) => boolean) => {
    const skill = skills.find(is);
    if (skill !== undefined) used.add(skill);
  };
  for (const message of newestFirst) {
    if (message.role === "user") {
      const words =
        typeof message.content === "string"
          ? message.content
          : message.content
              .map((part) => (part.type === "text" ? part.text : ""))
              .join("\n");
      // As `skillText` begins.
      for (const [, path] of words.matchAll(
        /^<skill name="[^"\n]*" location="([^"\n]+)">$/gm,
      ))
        use((skill) => skill.path === path);
    }
    if (message.role !== "assistant") continue;
    for (const part of message.content.toReversed()) {
      if (part.type !== "toolCall") continue;
      const args = part.arguments as Record<string, unknown>;
      const ran = skillRun(part.name, args);
      if (ran !== undefined) use(({ name }) => ran(name));
      else if (typeof args.path === "string") {
        const path = pathOf(args.path);
        if (part.name === "read" && skills.some((skill) => skill.path === path))
          use((skill) => skill.path === path);
        else
          steps.push({
            tool: part.name,
            args: { path },
            at: message.timestamp,
          });
      }
    }
  }
  return { skills: [...used], steps };
}

/** Only the skills that the program itself ran in this message, which is from `since` on. */
const ranItself = (message: Message, since: number): Message[] =>
  message.role !== "assistant" || message.timestamp < since
    ? []
    : [
        {
          ...message,
          content: message.content.filter(
            (part) =>
              part.type === "toolCall" &&
              skillRun(part.name, part.arguments) !== undefined,
          ),
        },
      ];

export class AfterSummary extends HostPart {
  /** What each conversation was given, and for which summary. */
  readonly #given = new Map<number, { head: number; text?: string }>();

  /** What stands in a conversation's prompt now. */
  standing(id: number): string | undefined {
    return this.#given.get(id)?.text;
  }

  forget(id: number): void {
    this.#given.delete(id);
  }

  /** The part of the prompt for the newest summary, the same until the next one. */
  async of({
    conversationId,
    agent,
    env,
    shown,
  }: PromptInput): Promise<string | undefined> {
    const id = Number(conversationId);
    if (programOf(agent.model).sumsUp) return undefined;
    const conversation = await this.env.harness.conversation(
      conversationId,
      context,
    );
    const view = await conversation?.context(context);
    const head = view?.head;
    // A new beginning has nothing to go on with.
    if (view === undefined || head === undefined || head.kind === "pi.reset") {
      this.#given.delete(id);
      return undefined;
    }
    const given = this.#given.get(id);
    if (given?.head === Number(head.id)) return given.text;
    const begin = `<${KEY} summary="${head.id}">`;
    const before = shown[KEY];
    const text = before?.startsWith(begin)
      ? before
      : await this.#make(conversationId, {
          begin,
          kept: [
            ...(head.model?.slice(1) ?? []),
            ...view.entries.slice(1).flatMap(({ model }) => model ?? []),
          ],
          cwd: env?.cwd,
          window:
            agent.model && this.host.models.modelOf(agent.model)?.contextWindow,
        });
    this.#given.set(id, {
      head: Number(head.id),
      ...(text === undefined ? {} : { text }),
    });
    return text;
  }

  /**
   * The same for the session of a program that sums up by itself, whose newest message it still gets whole. The skills
   * it ran itself from `bringsBack` on come back by themselves; without it none do, as in a new session.
   */
  async inSession(
    conversation: number,
    about: { cwd: string; window: number; bringsBack?: number },
  ): Promise<string | undefined> {
    return this.#make(conversation as ConversationId, {
      begin: `<${KEY}>`,
      ...about,
    });
  }

  async #make(
    conversationId: ConversationId,
    about: {
      begin: string;
      /** The messages that the model still has; without them, those that wait for an answer. */
      kept?: readonly Message[];
      cwd: string | undefined;
      window: number | undefined;
      bringsBack?: number;
    },
  ): Promise<string | undefined> {
    const id = Number(conversationId);
    const pathOf = (path: string) => {
      const whole = path.replace(/^~(?=\/|$)/, homedir());
      return about.cwd === undefined || isAbsolute(whole)
        ? whole
        : resolve(about.cwd, whole);
    };
    const usable = (
      (await this.host.skills.conversationSkills(id))?.skills ?? []
    ).filter(({ status, fork }) => status === "ok" && fork !== true);
    const entries = await this.#entries(conversationId);
    const newest = entries.flatMap(({ model }) => model?.toReversed() ?? []);
    const seen = seenIn(newest, usable, pathOf);
    const answered = newest.findIndex(({ role }) => role !== "user");
    const kept =
      about.kept ?? newest.slice(0, answered < 0 ? undefined : answered);
    const { bringsBack } = about;
    const again =
      bringsBack === undefined
        ? []
        : newest.flatMap((message) => ranItself(message, bringsBack));
    const still = new Set(seenIn([...kept, ...again], usable, pathOf).skills);
    const texts = await Promise.all(
      seen.skills
        .filter((skill) => !still.has(skill))
        .map(async (skill) => ({
          name: skill.name,
          path: skill.path,
          text: await skillText(skill).catch(() => ""),
        })),
    );
    const skills = asTheyFit(
      texts.filter(({ text }) => text !== ""),
      about.window,
    );
    const files = await this.#files(id, seen.steps);
    const running = await this.#running(conversationId);
    if (skills.length + files.length + running.length === 0) return undefined;
    return [
      about.begin,
      "Older messages of this conversation became a summary. This is from Core's records, as things were then.",
      ...(skills.length === 0
        ? []
        : [
            "",
            "Skills in use, the latest first. Go on following them where the work still needs them:",
            ...skills,
          ]),
      ...(files.length === 0
        ? []
        : [
            "",
            "Files you changed or read lately, the latest first. Read one again before you rely on what is in it:",
            ...files,
          ]),
      ...(running.length === 0
        ? []
        : [
            "",
            "Started by you and still going on then. You are told when one ends; do not start it again:",
            ...running,
          ]),
      `</${KEY}>`,
    ].join("\n");
  }

  /** The newest entries, newest first. */
  async #entries(conversationId: ConversationId): Promise<EntryRecord[]> {
    return this.env.harness.commit(async (tx) => {
      const query = { conversationId, order: "descending" as const };
      const entries: EntryRecord[] = [];
      let page = await tx.scanEntries(query, PAGE);
      entries.push(...page.items);
      for (let more = 1; more < PAGES && page.next !== undefined; more++) {
        page = await tx.scanEntries(query, PAGE, page.next);
        entries.push(...page.items);
      }
      return entries;
    }, context);
  }

  async #files(id: number, steps: readonly Step[]): Promise<string[]> {
    const changed = await this.host.changes.filesOf(id);
    const last = new Map(changed);
    for (const { tool, args, at } of steps) {
      const path = String(args.path);
      const changes = this.env.tools.changes(tool) === "path";
      if (!changes && tool !== "read") continue;
      if (changes && !changed.has(path)) changed.set(path, at);
      last.set(path, Math.max(last.get(path) ?? 0, at));
    }
    return [...last]
      .sort(([, one], [, other]) => other - one)
      .slice(0, MOST_FILES)
      .map(([path]) => `- ${path}${changed.has(path) ? " (changed)" : ""}`);
  }

  async #running(conversationId: ConversationId): Promise<string[]> {
    const { commands } = this.env.tools;
    const agents = await this.env.harness.commit(
      (tx) => agentsOf(tx, conversationId),
      context,
    );
    return [
      ...commands
        .of(Number(conversationId))
        .filter(({ id }) => commands.isRunning(id))
        .map(
          ({ id, command }) =>
            `- background command ${id}: ${command.replace(/\s+/g, " ").slice(0, 200)}`,
        ),
      ...agents
        .filter(({ live }) => live)
        .map(({ line }) => `- background agent ${line}`),
    ];
  }
}

export const putBack = (host: () => HostParts | undefined) =>
  defineExtension({
    name: "workstation-after-summary",
    sections: [
      {
        key: KEY,
        tag: false,
        render: (input) => host()?.afterSummary.of(input),
      },
    ],
  });
