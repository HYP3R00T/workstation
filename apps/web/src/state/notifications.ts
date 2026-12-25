// Tells you what happened: a conversation asks you something, fails or finishes, or a new version waits. As a toast in
// the app, as a notification of the computer, or both by turns (ways.ts), and with a count in the tab title of what
// waits on you or failed. All follow the notification settings on the Application page.
import type { ConversationInfo } from "@workstation/protocol";
import { useEffect, useMemo, useRef } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { NAME } from "@/lib/dev.ts";
import { worded } from "@/lib/here.ts";
import { alertsFor, needsYou, type Seen, seenOf, titleWith } from "./alerts.ts";
import { type Notice, notify, takeBack } from "./notice.ts";
import { usePreferences } from "./preferences.tsx";
import { type Ways, wayFor } from "./ways.ts";

/** Asks the browser to allow notifications; true when they are allowed. */
export async function allowNotifications(): Promise<boolean> {
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  return (await Notification.requestPermission()) === "granted";
}

/** Why desktop notifications cannot show, if they cannot. */
export function notificationProblem(): string | undefined {
  if (typeof Notification === "undefined")
    return worded("This browser does not show notifications.");
  if (Notification.permission === "denied")
    return desktopApp === undefined
      ? "The browser blocks notifications for this page. Allow them in the site settings, then switch this on."
      : "Notifications are not allowed here.";
  return undefined;
}

const canDesktop = () =>
  typeof Notification !== "undefined" && Notification.permission === "granted";

/** The ways that are on, or undefined until Core has said so. */
export function useWays(): Ways | undefined {
  const preferences = usePreferences();
  const inApp = preferences.value("notifications.inApp") !== false;
  const desktop = preferences.value("notifications.desktop") === true;
  const known = preferences.preferences !== undefined;
  return useMemo(
    () => (known ? { inApp, desktop } : undefined),
    [known, inApp, desktop],
  );
}

/** Tells one piece of news the way the owner chose. `open` is what a click on the computer's notification shows. */
export function tell(
  ways: Ways,
  news: Notice & { id: string; title: string },
  { open, onScreen = false }: { open?: () => void; onScreen?: boolean } = {},
): void {
  const way = wayFor(
    { ...ways, desktop: ways.desktop && canDesktop() },
    { here: document.hasFocus(), onScreen },
  );
  if (way === "toast") notify(news);
  if (way !== "desktop") return;
  const note = new Notification(news.title, { body: news.text, tag: news.id });
  note.onclick = () => {
    window.focus();
    open?.();
    note.close();
  };
}

const ICONS = {
  waiting: "warning",
  failed: "error",
  finished: "success",
} as const;
const idOf = (conversation: number) => `conversation-${conversation}`;

export function useNotifications(
  conversations: readonly ConversationInfo[] | undefined,
  /** The conversations that this window shows now. */
  shown: readonly (number | undefined)[],
  /** Shows a conversation, from whatever page is open. */
  open: (id: number) => void,
) {
  const onOpen = useRef(open);
  onOpen.current = open;
  const ways = useWays();
  const tabCount = usePreferences().value("notifications.tabCount") !== false;
  const seen = useRef<Seen>(undefined);
  /** Questions with a toast, which goes when the question does. */
  const asked = useRef(new Set<number>());
  useEffect(() => {
    if (conversations === undefined) return;
    const alerts = alertsFor(seen.current, conversations);
    seen.current = seenOf(conversations);
    for (const id of asked.current)
      if (seen.current.get(id) !== "waiting" || shown.includes(id)) {
        asked.current.delete(id);
        takeBack(idOf(id));
      }
    if (ways === undefined) return;
    for (const { id, kind, title, body } of alerts) {
      const open = () => onOpen.current(id);
      const waits = kind === "waiting";
      if (waits) asked.current.add(id);
      tell(
        ways,
        {
          ...{ id: idOf(id), title, text: body, icon: ICONS[kind] },
          ...{ stays: waits, action: { label: "Open", run: open } },
        },
        { open, onScreen: shown.includes(id) },
      );
    }
  }, [conversations, ways, shown]);
  const count =
    conversations === undefined || !tabCount ? 0 : needsYou(conversations);
  useEffect(() => {
    document.title = titleWith(count, NAME);
  }, [count]);
}
