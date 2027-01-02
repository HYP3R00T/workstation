// What is at work now, one row for each piece of work: a conversation with everything it started. Agents without a
// conversation in the lists are helpers of the one they work for, however deep. A row's state is the one it has
// everywhere else in the app. An agent that has answered and sleeps is not at work at all.
import type { TaskInfo, Workspace } from "@workstation/protocol";
import {
  asksOwner,
  atWork,
  taskRows,
} from "@/features/conversation/tasks/task-text.ts";
import { call } from "@/lib/api.ts";
import { runState } from "@/state/conversations/run-state.ts";

export type LiveState = "waiting" | "working" | "parked" | "later";

/** A helper with a conversation that no list shows, or one inside Claude Code, which has none. */
export type LiveHelper =
  | { kind: "agent"; id: number; asks: boolean }
  | { kind: "inside"; id: string; title: string; since: number };

export type LiveRow = {
  conversationId: number;
  state: LiveState;
  /** The conversation itself answers, and not only what it started. */
  busy: boolean;
  /** Its own, without those of its helpers. */
  tasks: TaskInfo[];
  helpers: LiveHelper[];
};

type Space = Pick<Workspace, "tasks" | "conversations">;

const ORDER: readonly LiveState[] = ["waiting", "working", "parked", "later"];

/** What needs the owner first; then the longest at work first. */
export function liveRows(workspace: Space | undefined): LiveRow[] {
  const all = workspace?.tasks ?? [];
  const listed = new Map(
    (workspace?.conversations ?? []).map((item) => [item.id, item]),
  );
  const startedBy = new Map(
    all.flatMap((task) =>
      task.conversations.map((id) => [id, task.conversationId] as const),
    ),
  );
  /** The conversation in the lists that this one works for, or the topmost there is. */
  const rootOf = (id: number): number => {
    const seen = new Set<number>();
    let at = id;
    while (!listed.has(at) && !seen.has(at)) {
      seen.add(at);
      at = startedBy.get(at) ?? at;
    }
    return at;
  };
  const found = new Map<number, TaskInfo[]>();
  for (const task of atWork(all)) {
    const root = rootOf(task.conversationId);
    found.set(root, [...(found.get(root) ?? []), task]);
  }
  for (const { id, helpers = [] } of listed.values())
    if (helpers.length > 0 && !found.has(id)) found.set(id, []);
  const rows = [...found].map(([conversationId, tasks]) => {
    const info = listed.get(conversationId);
    const agents = new Set(
      tasks
        .flatMap((task) => [task.conversationId, ...task.conversations])
        .filter((id) => id !== conversationId && !listed.has(id)),
    );
    const helpers: LiveHelper[] = [
      ...[...agents].map((id) => ({
        kind: "agent" as const,
        id,
        asks: tasks.some(
          (task) => task.conversationId === id && asksOwner(task),
        ),
      })),
      ...(info?.helpers ?? []).map(({ id, title, since }) => ({
        ...{ kind: "inside" as const, id, title, since },
      })),
    ];
    const own = tasks.filter((task) => task.conversationId === conversationId);
    const kind = info === undefined ? undefined : runState(info, false).kind;
    const state: LiveState =
      kind === "parked"
        ? "parked"
        : kind === "waiting" ||
            helpers.some((helper) => helper.kind === "agent" && helper.asks) ||
            (info === undefined && own.some(asksOwner))
          ? "waiting"
          : helpers.length === 0 &&
              tasks.length > 0 &&
              tasks.every((task) => task.until !== undefined)
            ? "later"
            : "working";
    return {
      row: {
        ...{ conversationId, state, tasks: own, helpers },
        busy: info?.busy ?? own.some((task) => !task.background),
      },
      since: Math.min(
        ...tasks.map((task) => task.since ?? Number.POSITIVE_INFINITY),
        ...(info?.helpers ?? []).map((helper) => helper.since),
      ),
    };
  });
  return ORDER.flatMap((state) =>
    rows
      .filter(({ row }) => row.state === state)
      // Infinity minus itself is no number: those keep their order.
      .sort((a, b) => a.since - b.since || 0)
      .map(({ row }) => row),
  );
}

/** What the row's own work does, for one that has no answer to read from. */
export const saysOf = (row: LiveRow): TaskInfo | undefined =>
  taskRows(row.tasks).at(-1)?.says;

/** Stops the whole piece of work: its answer, its helpers and what it left running. */
export async function stopRow({
  conversationId,
  busy,
  state,
  tasks,
  helpers,
}: LiveRow): Promise<string | undefined> {
  const at = `/api/conversations/${conversationId}`;
  const problems = await Promise.all([
    ...(busy ? [call("POST", `${at}/stop`)] : []),
    ...tasks
      // What is set for later stays, unless that is all there is.
      .filter(
        (task) =>
          task.background &&
          !task.stopping &&
          (state === "later" || task.until === undefined),
      )
      .map((task) => call("POST", `/api/tasks/${task.id}/stop`)),
    ...helpers.flatMap((helper) =>
      helper.kind === "inside"
        ? [call("POST", `${at}/helpers/${helper.id}/stop`)]
        : [],
    ),
  ]);
  return problems.find((problem) => problem !== undefined);
}
