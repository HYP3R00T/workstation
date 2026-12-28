// A conversation's newest messages, read while the pointer rests on its row, so that it opens with them. Its own live
// line brings the rest and what came since (features/conversation/chat/use-conversation.ts).
import type { Page } from "@workstation/protocol";
import { read } from "@/lib/api.ts";
import { prepareCode } from "@/lib/highlighter.tsx";
import { readAhead } from "@/lib/kept-answers.ts";
import { ahead } from "@/lib/read-ahead.ts";

/** What was read is shown only by a click that comes soon after. */
const KEEP_MS = 30_000;
const FRESH_MS = 5_000;
const MOST = 6;

const pages = new Map<number, { page: Page; at: number }>();
const asked = new Map<number, number>();

export function readThread(id: number): void {
  const now = Date.now();
  if (now - (asked.get(id) ?? 0) < FRESH_MS) return;
  asked.delete(id);
  asked.set(id, now);
  for (const oldest of asked.keys()) {
    if (asked.size <= MOST) break;
    asked.delete(oldest);
    pages.delete(oldest);
  }
  void read<Page>(`/api/conversations/${id}/messages`).then((page) => {
    if (page === undefined || !asked.has(id)) return;
    pages.set(id, { page, at: Date.now() });
    prepareCode(
      page.items.flatMap((item) =>
        item.kind === "assistant"
          ? item.blocks.flatMap((block) =>
              block.type === "text" ? [block.text.text] : [],
            )
          : item.kind === "user"
            ? [item.text.text]
            : [],
      ),
    );
  });
  // What its box and the bar beside it ask for.
  readAhead(
    ["agents", "setup", "changes"].map(
      (part) => `/api/conversations/${id}/${part}`,
    ),
  );
}

/** The messages read ahead of opening it, if that was just now. */
export function threadAhead(id: number | undefined): Page | undefined {
  const found = id === undefined ? undefined : pages.get(id);
  return found !== undefined && Date.now() - found.at < KEEP_MS
    ? found.page
    : undefined;
}

export function forgetThreads(): void {
  asked.clear();
  pages.clear();
}

/** The handlers for a button that opens a conversation. */
export const threadButton = (id: number) => ahead(() => readThread(id));
