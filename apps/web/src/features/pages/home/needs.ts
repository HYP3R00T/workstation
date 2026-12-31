// What needs the person, best first, as Home lists it and as Athena says it. All of it is known already: the Inbox's own
// entries, results not looked at yet, and the open pull requests of the projects. No model is asked.
import type {
  DailyBrief,
  GitHubItem,
  Project,
  QuestionInfo,
  TaskItem,
  Workspace,
} from "@workstation/protocol";
import type { Entry } from "@/features/pages/inbox/inbox-entries.ts";
import { agoPhrase } from "@/lib/ago.ts";
import type { Ask } from "@/state/window/ask.ts";
import { ATHENA } from "@/state/window/tab-moves.ts";
import { spaceOf } from "@/state/workspace/spaces.ts";

export type Need = {
  key: string;
  project: Project | undefined;
  title: string;
  /** A fact about it, under the title. */
  fact?: string;
  /** Why it comes now, under Athena's line. */
  why: string;
  /** Opened in place, where it is answered or decided. */
  entry?: Entry;
  /** Its question, when one press answers it. */
  quick?: { info: QuestionInfo; options: { label: string; value: Quick }[] };
  /** What its button does. */
  action?: { label: string; ask?: Ask; conversation?: number };
  url?: string;
};

type Quick = string | boolean;

const WHY: Record<Entry["kind"], string> = {
  spending: "Work waits at its limit.",
  question: "It waits only for your answer.",
  error: "It stopped, and you say how it goes on.",
  proposal: "It takes only a yes or a no.",
  report: "Its result is there to read.",
  schedule: "Its result is there to read.",
  studio: "Its result is there to read.",
  work: "Its result is there to read.",
};

const RANK: Record<Entry["kind"], number> = {
  question: 0,
  spending: 1,
  error: 2,
  proposal: 4,
  report: 5,
  schedule: 5,
  studio: 5,
  work: 5,
};
const PULL_RANK = 3;

/** A question's own explanation may be this long to stand whole in its row. */
const SHORT = 160;

/** The answers one press may give: a plain choice that says all there is to say. Anything else opens its card. */
export function quickAnswers(
  info: QuestionInfo | undefined,
): Need["quick"] | undefined {
  if (info === undefined || info.state !== "pending") return undefined;
  const { kind, options = [], cardOnly, revision, message } = info.question;
  if (cardOnly || revision !== undefined || (message ?? "").length > SHORT)
    return undefined;
  if (kind === "confirm")
    return {
      info,
      options: [
        { label: "Yes", value: true },
        { label: "No", value: false },
      ],
    };
  if (kind !== "single" || options.some((item) => item.effect !== undefined))
    return undefined;
  return {
    info,
    options: options.map(({ id, label }) => ({ label, value: id })),
  };
}

function fromEntry(workspace: Workspace, entry: Entry): Need {
  const { kind, conversationId } = entry;
  const space = spaceOf(workspace, conversationId);
  const project = workspace.projects.find(({ id }) => id === space);
  const base = { key: entry.key, project, why: WHY[kind] };
  if (kind === "question" && entry.item === undefined) {
    const info =
      entry.question ??
      (workspace.questions ?? []).find(
        (item) =>
          item.conversationId === conversationId && item.state === "pending",
      );
    const quick = quickAnswers(info);
    // Its project's icon says already that its Lead asks.
    const lead = project?.coordinator === conversationId;
    const fact =
      (quick && info?.question.message) ?? (lead ? undefined : entry.title);
    return {
      ...base,
      title: info?.question.title ?? entry.line,
      ...(fact === undefined ? {} : { fact }),
      entry,
      ...(quick === undefined ? {} : { quick }),
    };
  }
  if (kind === "proposal" || kind === "spending")
    return { ...base, title: entry.title, fact: entry.line, entry };
  if (kind === "error")
    return {
      ...base,
      title: entry.title,
      fact: entry.line,
      action: {
        label: "Look into it",
        ask: {
          space: project?.id ?? ATHENA,
          conversation: conversationId,
          text: `“${entry.title}” stopped. What went wrong, and how do we go on?`,
        },
      },
    };
  return {
    ...base,
    title: entry.title,
    fact: entry.line,
    action: {
      label: kind === "question" ? "Answer" : "Read it",
      conversation: conversationId,
    },
  };
}

/** A pull request that waits for the person: its checks are over, or somebody asked for changes. */
function fromPull(
  workspace: Workspace,
  pull: GitHubItem,
  now: number,
): Need | undefined {
  const project = workspace.projects.find(({ id }) => id === pull.projectId);
  if (project === undefined || pull.draft || pull.checks === "pending")
    return undefined;
  const name = `pull request ${pull.number}`;
  const time = agoPhrase(pull.updatedAt, now);
  const [fact, why, label, text] =
    pull.checks === "failing"
      ? [
          `Checks failed, ${time}`,
          "The checks of a pull request failed.",
          "Fix it",
          `The checks of ${name} failed. Find out why, and fix it.`,
        ]
      : pull.review === "changes"
        ? [
            `Changes asked, ${time}`,
            "A review asks for changes.",
            "Look at it",
            `The review of ${name} asks for changes. Which ones, and what do you make of them?`,
          ]
        : [
            pull.checks === "passing" ? `Checks passed, ${time}` : time,
            pull.checks === "passing"
              ? "The checks have passed, so it only needs your decision."
              : "It only needs your decision.",
            "Review it",
            `Look at ${name}. Tell me what it changes, what could go wrong and whether I should merge it.`,
          ];
  return {
    key: `pull:${pull.url}`,
    project,
    title: `Pull request ${pull.number}: ${pull.title}`,
    fact,
    why,
    action: {
      label,
      ask: { space: project.id, text: `${text}\n${pull.url}` },
    },
    url: pull.url,
  };
}

export function needsOf(
  workspace: Workspace,
  {
    needs,
    results,
    pulls,
    now,
  }: {
    needs: readonly Entry[];
    /** Unread results that are for Home. */
    results: readonly Entry[];
    pulls: readonly GitHubItem[];
    now: number;
  },
): Need[] {
  const listed = [
    ...[...needs, ...results].map((entry) => ({
      need: fromEntry(workspace, entry),
      rank: RANK[entry.kind],
      at: entry.at,
    })),
    ...pulls.flatMap((pull) => {
      const need = fromPull(workspace, pull, now);
      return need === undefined
        ? []
        : [{ need, rank: PULL_RANK, at: pull.updatedAt }];
    }),
  ];
  return listed
    .sort((a, b) => a.rank - b.rank || b.at - a.at)
    .map(({ need }) => need);
}

/**
 * In the order the daily brief gave. What came since stays at its own place, so a new question does not wait at the end.
 */
export function inOrder(
  needs: readonly Need[],
  brief: DailyBrief | undefined,
): Need[] {
  if (brief === undefined) return [...needs];
  const order = [brief.start?.key, ...brief.order];
  const known = needs
    .filter(({ key }) => order.includes(key))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return needs.map((need) =>
    order.includes(need.key) ? (known.shift() ?? need) : need,
  );
}

/**
 * What Athena says over her message box: where to start and why, or that nothing waits. The daily brief's words count
 * while what they are about comes first.
 */
export function lineOf(
  first: Need | undefined,
  brief?: DailyBrief,
  tasks: readonly TaskItem[] = [],
): { line: string; why: string } {
  const start = brief?.start;
  if (
    start !== undefined &&
    (first === undefined
      ? tasks.some(
          ({ id, kind, done }) =>
            id === start.key && kind === "task" && done === undefined,
        )
      : first.key === start.key)
  )
    return { line: start.line, why: start.why };
  if (first === undefined)
    return {
      line: "Nothing needs you now",
      why: "Pick a task, or tell me what is on your mind.",
    };
  return {
    line:
      first.project !== undefined
        ? `Start with ${first.project.name}`
        : first.entry?.kind === "question"
          ? "I have a question for you"
          : "Start with this one",
    why: first.project === undefined ? first.title : first.why,
  };
}
