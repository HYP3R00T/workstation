// The briefing: a short "State" block Core adds to a coordinator's prompt on every turn, built from what Core already
// holds (projects, conversations, questions, the Inbox, the work ledger), with no model call. Athena sees every
// project; a project's coordinator sees its own. Capped, so it stays a few hundred tokens whatever happens. The design
// note is docs/develop/athena-and-projects.md.
import type { TaskItem, Workspace } from "@workstation/protocol";

/** The briefing's size limit, in characters. */
export const BRIEFING_LIMIT = 4000;
/** How much of a project's status note is shown: less for each when there are many, so that the rest still fits. */
const STATUS_SIZES = [240, 160, 100, 60, 0];

/** One piece of work as the briefing reads it (see work.ts). */
export type BriefingWork = {
  id: string;
  title: string;
  projectId?: string | undefined;
  state: string;
  owner: string;
  updatedAt: number;
};

/** How an answer to a studio's button ended, and its first words. */
export type StudioAnswer = {
  at: number;
  how: "answered" | "stopped" | "failed";
  text: string;
};

/** How long and how many of those are named. */
const STUDIO_MS = 7 * 24 * 60 * 60_000;
const STUDIO_MOST = 5;
/** The newest tasks and the newest ideas that are named. */
const TASKS_MOST = 4;

const oneLine = (text: string, limit: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
};

const age = (since: number, now: number) => {
  const minutes = Math.max(0, Math.round((now - since) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
};

/**
 * The briefing for `caller`: every project for Athena (no `projectId`), one project for its coordinator. Empty when
 * there is nothing to say.
 */
export function briefing(
  workspace: Workspace,
  options: {
    caller: number;
    projectId?: string | undefined;
    work?: readonly BriefingWork[];
    /** The work ledger's weekly rollup by kind and model, in a line (work.ts). */
    outcomes?: string;
    /** What a studio's buttons started in the project, and has ended. */
    studioWork?: readonly {
      id: number;
      title: string;
      answer: StudioAnswer;
    }[];
    /** Athena's specialists (workers/specialists.ts). */
    specialists?: readonly {
      id: number;
      name: string;
      /** When it looks by itself, and last did. */
      looks?: string | undefined;
      last?: number | undefined;
    }[];
    /** The owner's tasks and parked ideas, for Athena. */
    tasks?: readonly TaskItem[];
    now?: number;
  },
): string {
  const now = options.now ?? Date.now();
  const projectOfSection = new Map(
    workspace.sections.map((section) => [section.id, section.projectId]),
  );
  const projectOf = (conversation: Workspace["conversations"][number]) =>
    conversation.coordinatorOf ??
    (conversation.sectionId === undefined
      ? undefined
      : projectOfSection.get(conversation.sectionId));
  const inScope = (projectId: string | undefined) =>
    options.projectId === undefined || projectId === options.projectId;
  const projectName = (id: string | undefined) =>
    workspace.projects.find((project) => project.id === id)?.name;
  const lines: string[] = [];

  const projects = (size: number): string[] =>
    workspace.projects.map((project) => {
      const coordinator = workspace.conversations.find(
        (item) => item.id === project.coordinator,
      );
      const state =
        coordinator === undefined
          ? "no coordinator yet: your first handoff starts one"
          : coordinator.waiting === true
            ? "coordinator waiting on the owner"
            : coordinator.busy
              ? "coordinator working"
              : coordinator.stopped === true
                ? "coordinator stopped by the owner"
                : coordinator.failure !== undefined
                  ? `coordinator's last run failed (${coordinator.failure})`
                  : "coordinator idle";
      const status =
        project.status === undefined || size === 0
          ? ""
          : ` Status (${age(project.status.at, now)} ago): ${oneLine(project.status.text, size)}`;
      const folder =
        project.folders[0] === undefined
          ? ""
          : ` Folder: ${project.folders[0]}.`;
      return `- ${project.name} [${project.id}]: ${state}.${folder}${status}`;
    });

  if ((options.specialists ?? []).length > 0)
    lines.push(
      "Your specialists (admin_delegate, agent):",
      ...(options.specialists ?? []).map(
        ({ id, name, looks, last }) =>
          `- ${name} [conversation:${id}]${looks === undefined ? "" : `: looks ${oneLine(looks, 60)}${last === undefined ? "" : `, last ${age(last, now)} ago`}`}`,
      ),
    );

  const running = workspace.conversations
    .filter(
      (item) =>
        item.busy &&
        item.id !== options.caller &&
        item.id !== workspace.coordinator &&
        inScope(projectOf(item)),
    )
    .map((item) => {
      const where = projectName(projectOf(item));
      const what = item.waiting === true ? "waiting on the owner" : "running";
      return `- [conversation:${item.id}] ${oneLine(item.title, 60)}${where === undefined || options.projectId !== undefined ? "" : ` (${where})`}: ${what}${item.busySince === undefined ? "" : ` for ${age(item.busySince, now)}`}`;
    });
  if (running.length > 0) lines.push("Running now:", ...running);

  const open = (options.work ?? []).filter(
    (item) =>
      inScope(item.projectId) &&
      item.state !== "done" &&
      item.state !== "failed",
  );
  if (open.length > 0)
    lines.push(
      "Open work (the ledger):",
      ...open.map(
        (item) =>
          `- [work:${item.id}] ${oneLine(item.title, 70)}: ${item.state.replaceAll("_", " ")}, ${item.owner}${options.projectId === undefined && projectName(item.projectId) !== undefined ? `, ${projectName(item.projectId)}` : ""} (${age(item.updatedAt, now)} ago)`,
      ),
    );

  const ended = (options.studioWork ?? [])
    .filter(({ answer }) => now - answer.at < STUDIO_MS)
    .sort((a, b) => b.answer.at - a.answer.at)
    .slice(0, STUDIO_MOST);
  if (ended.length > 0)
    lines.push(
      "Ended lately in conversations the owner started with a studio's buttons (for you to know, not to act on; the quotes are how the answers begin, and search_conversations finds the rest):",
      ...ended.map(
        ({ id, title, answer }) =>
          `- [conversation:${id}] ${oneLine(title, 60)}: ${answer.how} ${age(answer.at, now)} ago${answer.text === "" ? "" : `, ${JSON.stringify(oneLine(answer.text, 140))}`}`,
      ),
    );

  const questions = (workspace.questions ?? []).filter(
    (item) => item.state !== "resolved" && inScope(item.projectId),
  );
  if (questions.length > 0)
    lines.push(
      "Questions waiting for the owner:",
      ...questions.map(
        (item) =>
          `- ${oneLine(item.title, 80)} (from ${item.origin.title}${item.state === "saved" ? ", saved for later" : ""})`,
      ),
    );

  if (options.projectId === undefined) {
    const unread = (workspace.inbox ?? []).filter((item) => item.read !== true);
    if (unread.length > 0)
      lines.push(
        `Unread in the Inbox: ${unread.length}.`,
        ...unread
          .slice(0, 5)
          .map(
            (item) => `- ${oneLine(item.title, 50)}: ${oneLine(item.text, 90)}`,
          ),
      );
  }

  for (const [kind, title] of [
    ["task", "The owner's tasks (admin_tasks)"],
    ["idea", "Ideas the owner parked (admin_tasks)"],
  ] as const) {
    const all = (options.tasks ?? []).filter(
      (item) => item.kind === kind && item.done === undefined,
    );
    if (all.length > 0)
      lines.push(
        `${title}: ${all.length}.`,
        ...all
          .slice(-TASKS_MOST)
          .map((item) => `- [task:${item.id}] ${oneLine(item.text, 90)}`),
      );
  }

  if (options.outcomes !== undefined && options.outcomes !== "")
    lines.push(options.outcomes);

  const head =
    "State now, from Core's records (it changes between turns; trust it over older messages):";
  const all = (size: number) =>
    [
      head,
      ...(options.projectId === undefined && workspace.projects.length > 0
        ? ["Projects:", ...projects(size)]
        : []),
      ...lines,
    ].join("\n");
  let text = all(STATUS_SIZES[0] ?? 0);
  for (const size of STATUS_SIZES)
    if (text.length > BRIEFING_LIMIT) text = all(size);
  if (text === head) return "";
  if (text.length > BRIEFING_LIMIT) {
    const more = "\n… (cut to fit; list more with your tools)";
    text = `${text.slice(0, BRIEFING_LIMIT - more.length).replace(/\n[^\n]*$/, "")}${more}`;
  }
  return text;
}
