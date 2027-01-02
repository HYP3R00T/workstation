// The notifications not cleared yet, newest first, for the bell in the status bar (app/status-bar/Notices.tsx). A toast
// goes after a few seconds; what it said stays here until the owner clears it, opens what it is about, or it is
// settled. Kept in this browser, so a reload keeps them.
import { createStore } from "@/lib/store.ts";

/** What its button does: show a conversation, the Activity page, the skills or the setting for dictation, move to the version that waits, or fetch a newer one. */
export type Opens =
  | { conversation: number }
  | "activity"
  | "skills"
  | "dictation"
  | "restart"
  | "update";

export type Listed = {
  id: string;
  title: string;
  text: string;
  icon?: "info" | "success" | "warning" | "error";
  at: number;
  opens: Opens;
  /** The question it is about, by key: it goes when that is answered. */
  question?: string;
};

const KEPT = "workstation.notices";
const MOST = 50;

function stored(): readonly Listed[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "[]");
    return Array.isArray(value)
      ? (value as Listed[]).map((item) =>
          // Usage was a page of its own once.
          (item.opens as string) === "usage"
            ? { ...item, opens: "activity" }
            : item,
        )
      : [];
  } catch {
    return [];
  }
}

export const noticeList = createStore<readonly Listed[]>(stored());

/** Whether the bell's list is open. */
export const listOpen = createStore(false);

function keep(list: readonly Listed[]): void {
  noticeList.set(list);
  try {
    localStorage.setItem(KEPT, JSON.stringify(list));
  } catch {
    // Storage is full or blocked: the list lasts until the page reloads.
  }
}

if (typeof window !== "undefined")
  window.addEventListener("storage", ({ key }) => {
    if (key === KEPT) noticeList.set(stored());
  });

/** The list with this one on top, in place of what the same id said before. */
export const withListed = (
  list: readonly Listed[],
  next: Listed,
): readonly Listed[] =>
  [next, ...list.filter(({ id }) => id !== next.id)].slice(0, MOST);

export const list = (next: Listed): void =>
  keep(withListed(noticeList.get(), next));

/** Takes these off the list; with nothing named, all. */
export function unlist(ids?: readonly string[]): void {
  const before = noticeList.get();
  const after =
    ids === undefined ? [] : before.filter(({ id }) => !ids.includes(id));
  if (after.length !== before.length) keep(after);
}

/** What is settled: its question was answered, its conversation is gone, or the owner looks at it now. */
export const settledIn = (
  all: readonly Listed[],
  {
    questions,
    conversations,
    looksAt,
  }: {
    questions: ReadonlySet<string>;
    conversations: ReadonlySet<number>;
    looksAt: readonly (number | undefined)[];
  },
): string[] =>
  all
    .filter(
      ({ opens, question }) =>
        (question !== undefined && !questions.has(question)) ||
        (typeof opens === "object" &&
          (!conversations.has(opens.conversation) ||
            looksAt.includes(opens.conversation))),
    )
    .map(({ id }) => id);
