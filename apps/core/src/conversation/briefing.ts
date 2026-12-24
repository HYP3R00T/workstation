// The briefing: a short "State" block Core adds to a coordinator's prompt on every turn, built from what Core already
// holds (projects, conversations, questions, the Inbox, the work ledger), with no model call. Athena sees every
// project; a project's coordinator sees its own. Capped, so it stays a few hundred tokens whatever happens. The design
// note is docs/designs/athena-and-projects.md.
import type { Workspace } from "@workstation/protocol";

/** The briefing's size limit, in characters. */
export const BRIEFING_LIMIT = 2000;

/** One piece of work as the briefing reads it (see work.ts). */
export type BriefingWork = {
  id: string;
  title: string;
  projectId?: string | undefined;
  state: string;
  owner: string;
  updatedAt: number;
};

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

  if (options.projectId === undefined) {
    const projects = workspace.projects.map((project) => {
      const coordinator = workspace.conversations.find(
        (item) => item.id === project.coordinator,
      );
      const state =
        coordinator === undefined
          ? "no coordinator yet"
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
        project.status === undefined
          ? ""
          : ` Status (${age(project.status.at, now)} ago): ${oneLine(project.status.text, 160)}`;
      return `- ${project.name} [${project.id}]: ${state}.${status}`;
    });
    if (projects.length > 0) lines.push("Projects:", ...projects);
  }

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

  if (options.outcomes !== undefined && options.outcomes !== "")
    lines.push(options.outcomes);

  if (lines.length === 0) return "";
  const head =
    "State now, from Core's records (it changes between turns; trust it over older messages):";
  let text = [head, ...lines].join("\n");
  if (text.length > BRIEFING_LIMIT) {
    const more = "\n… (cut to fit; list more with your tools)";
    text = `${text.slice(0, BRIEFING_LIMIT - more.length).replace(/\n[^\n]*$/, "")}${more}`;
  }
  return text;
}
