// The daily brief: once a day the background model orders what needs the owner, says where to start and why, and suggests
// tasks from what they said. Home is whole without it: it only orders and adds. docs/develop/athena-and-projects.md.
import { randomUUID } from "node:crypto";
import {
  type DailyBrief as Brief,
  isForHome,
  type Workspace,
} from "@workstation/protocol";
import { z } from "zod";
import { prompts } from "../../base/prompts/registry.ts";
import { maskSecrets } from "../../base/secrets/store.ts";
import { given } from "../../base/shared/given.ts";
import { pullsOf } from "../../computer/files/git-home.ts";
import type { HostEnv } from "../host/env.ts";
import { HostPart } from "../host/part.ts";
import type { SearchIndex } from "../messages/search-index.ts";
import { briefing } from "./briefing.ts";

const HOUR = 60 * 60_000;
/** A day begins at five: what is done after midnight belongs to the evening before. */
const DAY_BEGINS = 5;
const LOOK_EVERY = 10 * 60_000;
/** After one that failed. */
const AGAIN = 3 * HOUR;
/** What was said is read this far back, up to so many characters. */
const READ = 3 * 24 * HOUR;
const SAID_CHARS = 12_000;
const MOST_NEEDS = 30;
const MOST_TASKS = 3;

type Need = { key: string; text: string };

/**
 * What needs the owner, by the keys Home gives it (features/pages/inbox/inbox-entries.ts and
 * features/pages/home/needs.ts).
 */
function needsIn(
  workspace: Workspace,
  pulls: readonly { url: string; title: string; draft?: boolean | undefined }[],
): Need[] {
  const projects = new Map(
    workspace.projects.map(({ id, name }) => [id, name]),
  );
  const homes = new Map(
    workspace.sections.map(({ id, projectId }) => [id, projectId]),
  );
  const where = (id: number) => {
    const found = workspace.conversations.find((item) => item.id === id);
    const project =
      found?.coordinatorOf ?? homes.get(found?.sectionId ?? "") ?? "";
    return projects.has(project) ? ` (${projects.get(project)})` : "";
  };
  return [
    ...(workspace.questions ?? [])
      .filter(({ state }) => state === "pending")
      .map(({ key, detached, conversationId, title }) => ({
        key: detached === true ? `q${key}` : `c${conversationId}`,
        text: `question: ${title}${where(conversationId)}`,
      })),
    ...(workspace.spending ?? []).map(({ id, text }) => ({
      key: `s${id}`,
      text: `spending limit: ${text}`,
    })),
    ...workspace.conversations
      .filter(({ failure, archived }) => failure !== undefined && !archived)
      .map(({ id, title }) => ({
        key: `c${id}`,
        text: `stopped with an error: ${title}${where(id)}`,
      })),
    ...(workspace.proposals ?? [])
      .filter(({ state }) => state === "pending")
      .map(({ id, reason }) => ({
        key: `p${id}`,
        text: `proposal: ${reason}`,
      })),
    ...pulls
      .filter(({ draft }) => draft !== true)
      .map(({ url, title }) => ({
        key: `pull:${url}`,
        text: `pull request: ${title}`,
      })),
    ...(workspace.inbox ?? [])
      .filter((item) => item.read !== true && isForHome(item, workspace))
      .map(({ id, title, text, conversationId }) => ({
        key: `i${id}`,
        text: `result: ${title}: ${text.slice(0, 160)}${where(conversationId)}`,
      })),
  ]
    .filter(
      ({ key }, at, all) => all.findIndex((one) => one.key === key) === at,
    )
    .slice(0, MOST_NEEDS);
}

const words = (most: number) => z.string().trim().min(1).max(most);
const Said = z.object({
  order: z.array(z.string()).catch([]),
  start: z
    .object({ ref: z.string(), line: words(90), why: words(240) })
    .optional()
    .catch(undefined),
  tasks: z
    .array(
      z
        .object({ text: words(300), from: z.string() })
        .optional()
        .catch(undefined),
    )
    .catch([]),
});

/** The first JSON object in a model's answer, as a brief says it; undefined when there is none. */
export function readBrief(answer: string): z.infer<typeof Said> | undefined {
  try {
    return Said.parse(
      JSON.parse(
        answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1),
      ),
    );
  } catch {
    return undefined;
  }
}

/** When the day of `at` began. */
export function dayOf(at: number): number {
  const day = new Date(at - DAY_BEGINS * HOUR);
  day.setHours(DAY_BEGINS, 0, 0, 0);
  return day.getTime();
}

type Tasks = ReturnType<HostEnv["tasks"]["state"]>["items"];
/** What a brief is made of. */
type Material = {
  needs: Need[];
  items: Tasks;
  /** The tasks still to do. */
  open: Tasks;
  talks: Map<number, Workspace["conversations"][number]>;
  said: ReturnType<SearchIndex["recent"]>;
};

/** What the background model reads. */
function asked(
  { needs, items, open, talks, said }: Material,
  workspace: Workspace,
  declined: readonly string[],
  now: number,
): string {
  return [
    `Now: ${new Date(now).toString()}`,
    "",
    "What needs the owner:",
    ...needs.map(({ text }, at) => `N${at + 1} ${text}`),
    "",
    "Their tasks:",
    ...open.map(({ text }, at) => `T${at + 1} ${text}`),
    "",
    "Parked, finished or turned down, not to be suggested:",
    ...items
      .filter((item) => !open.includes(item))
      .map(({ text }) => `- ${text}`),
    ...declined.map((text) => `- ${text}`),
    "",
    briefing(workspace, { caller: workspace.coordinator, now }),
    "",
    "What was said lately:",
    ...said.map(
      ({ conversationId, role, text }) =>
        `C${conversationId} [${talks.get(conversationId)?.title}] ${role === "user" ? "Message" : "Agent"}: ${text}`,
    ),
  ].join("\n");
}

export class DailyBrief extends HostPart {
  #timer: NodeJS.Timeout | undefined;
  #tried = 0;

  /** Looks now and then whether a day began, as the computer may have slept through its start. */
  start(): void {
    const look = () =>
      void this.due().catch((error: unknown) =>
        this.env.log.warn("could not write the daily brief", { error }),
      );
    this.#timer = setTimeout(() => {
      look();
      this.#timer = setInterval(look, LOOK_EVERY).unref();
    }, 90_000).unref();
  }

  stop(): void {
    clearTimeout(this.#timer);
  }

  async due(): Promise<void> {
    const now = Date.now();
    const last = this.env.tasks.state().brief?.at ?? 0;
    if (
      last >= dayOf(now) ||
      now - this.#tried < AGAIN ||
      this.host.runs.draining ||
      "missing" in this.env.background()
    )
      return;
    this.#tried = now;
    await this.write();
  }

  /** Writes it now. Without anything to tell the model, none is asked. */
  async write(): Promise<Brief | undefined> {
    const now = Date.now();
    const { tasks } = this.env;
    const workspace = this.host.workspace();
    const needs = needsIn(
      workspace,
      // Of the projects only, as on Home.
      (await pullsOf(workspace.projects)).items.filter(
        ({ projectId, checks }) =>
          projectId !== undefined && checks !== "pending",
      ),
    );
    const { items } = tasks.state();
    const open = items.filter(
      ({ kind, done }) => kind === "task" && done === undefined,
    );
    await this.host.search.searchConversations("", {});
    const talks = new Map(
      workspace.conversations
        .filter(({ archived }) => archived !== true)
        .map((item) => [item.id, item]),
    );
    const said =
      this.env.search?.recent(now - READ, new Set(talks.keys()), SAID_CHARS) ??
      [];
    if (needs.length + open.length + said.length === 0) return undefined;
    const material: Material = { needs, items, open, talks, said };
    const secrets = this.env.secrets?.allValues() ?? {};
    const answer = readBrief(
      await this.host.background.askBackground(
        "daily brief",
        undefined,
        prompts.text("brief.daily"),
        maskSecrets(asked(material, workspace, tasks.declined, now), secrets),
      ),
    );
    if (answer === undefined)
      throw new Error("The background model wrote no brief.");
    const brief = this.#briefOf(answer, material, now);
    await tasks.brief(brief);
    return brief;
  }

  /** The brief an answer makes: only what the model was shown, by its keys, and no task that is already known. */
  #briefOf(
    answer: z.infer<typeof Said>,
    { needs, items, open, talks, said }: Material,
    now: number,
  ): Brief {
    const keyOf = (ref: string) => {
      const [, kind, number] = /^([NT])(\d+)$/.exec(ref.trim()) ?? [];
      const at = Number(number) - 1;
      return kind === "N" ? needs[at]?.key : open[at]?.id;
    };
    const { start } = answer;
    const key = start && keyOf(start.ref);
    const known = new Set(
      [...items.map(({ text }) => text), ...this.env.tasks.declined].map(
        (text) => text.toLowerCase(),
      ),
    );
    return {
      at: now,
      order: [
        ...new Set(
          answer.order.flatMap((ref) =>
            ref.trim().startsWith("N") ? (keyOf(ref) ?? []) : [],
          ),
        ),
      ],
      ...(start === undefined || key === undefined
        ? {}
        : {
            start: {
              key,
              // It is a heading.
              line: start.line.replace(/\.$/, ""),
              why: start.why,
            },
          }),
      suggestions: answer.tasks
        .flatMap((task) => {
          // One without a source the model was shown is made up.
          const from = Number(/^C(\d+)$/.exec(task?.from.trim() ?? "")?.[1]);
          if (
            task === undefined ||
            known.has(task.text.toLowerCase()) ||
            !said.some(({ conversationId }) => conversationId === from)
          )
            return [];
          const projectId =
            talks.get(from)?.coordinatorOf ?? this.store.projectIdOf(from);
          return [
            {
              id: randomUUID().slice(0, 8),
              text: task.text,
              conversationId: from,
              ...given({ projectId }),
            },
          ];
        })
        .slice(0, MOST_TASKS),
    };
  }
}
