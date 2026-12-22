// Keys that work on one page only and belong to no command, so nothing registers them: the shortcut sheet lists them
// beside the commands that have keys. The page itself handles them.

export type PageKey = { category: string; title: string; keys: string[] };

export const PAGE_KEYS: readonly PageKey[] = [
  { category: "Inbox", title: "Next item", keys: ["J"] },
  { category: "Inbox", title: "Previous item", keys: ["K"] },
  { category: "Inbox", title: "Answer with that option", keys: ["1–9"] },
  { category: "Inbox", title: "Mark it done", keys: ["E"] },
  { category: "Inbox", title: "Open its thread", keys: ["Enter"] },
];
