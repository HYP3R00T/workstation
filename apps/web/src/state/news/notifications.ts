// Tells you what happened: a conversation asks you something, fails or finishes, or a new version waits. As a toast in
// the app, as a notification of the computer, or both by turns (ways.ts), and with a count in the tab title of what
// waits on you or failed. All follow the notification settings on the Application page.
import type { Workspace } from "@workstation/protocol";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { worded } from "@/lib/window-words.ts";
import { NAME } from "@/lib/workstation-dev.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { alertsFor, needsYou, type Seen, seenOf, titleWith } from "./alerts.ts";
import { type Notice, notify, takeBack } from "./notice.ts";
import {
  type Listed,
  list,
  listOpen,
  noticeList,
  settledIn,
  unlist,
} from "./notice-list.ts";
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

/** Tells one piece of news the way the owner chose, and lists it under the bell. `open` is what a click on the computer's notification shows. */
export function tell(
  ways: Ways,
  news: Notice & Omit<Listed, "at">,
  { open, onScreen = false }: { open?: () => void; onScreen?: boolean } = {},
): void {
  const way = wayFor(
    { ...ways, desktop: ways.desktop && canDesktop() },
    { here: document.hasFocus(), onScreen },
  );
  if (way === undefined) return;
  const { id, title, text, icon, opens, question } = news;
  list({
    ...{ id, title, text, opens, at: Date.now() },
    ...(icon === undefined ? {} : { icon }),
    ...(question === undefined ? {} : { question }),
  });
  if (way === "toast" && !listOpen.get()) notify(news);
  if (way !== "desktop") return;
  const note = new Notification(news.title, { body: news.text, tag: news.id });
  note.onclick = () => {
    window.focus();
    open?.();
    note.close();
  };
}

/** Whether this window is the one in front. */
const useHere = (): boolean =>
  useSyncExternalStore(
    (changed) => {
      window.addEventListener("focus", changed);
      window.addEventListener("blur", changed);
      return () => {
        window.removeEventListener("focus", changed);
        window.removeEventListener("blur", changed);
      };
    },
    () => document.hasFocus(),
  );

const ICONS = {
  question: "warning",
  failed: "error",
  stopped: "info",
  finished: "success",
} as const;

export function useNotifications(
  workspace: Workspace | undefined,
  /** The conversations that this window shows now. */
  shown: readonly (number | undefined)[],
  /** Shows a conversation, from whatever page is open. */
  open: (id: number) => void,
) {
  const onOpen = useRef(open);
  onOpen.current = open;
  const ways = useWays();
  const tabCount = usePreferences().value("notifications.tabCount") !== false;
  const here = useHere();
  const seen = useRef<Seen>(undefined);
  /** Toasts about what is open in this window, told while the owner was elsewhere: they run out by themselves. */
  const overOpen = useRef(new Set<string>());
  useEffect(() => {
    if (workspace === undefined) return;
    const alerts = alertsFor(seen.current, workspace);
    const now = seenOf(workspace);
    seen.current = now;
    const settled = settledIn(noticeList.get(), {
      questions: now.questions,
      conversations: new Set(now.conversations.keys()),
      looksAt: here ? shown : [],
    });
    unlist(settled);
    for (const id of settled) if (!overOpen.current.delete(id)) takeBack(id);
    if (ways === undefined) return;
    for (const { conversation, kind, question, title, body } of alerts) {
      const id = question ?? `conversation-${conversation}`;
      const onScreen = shown.includes(conversation);
      const open = () => onOpen.current(conversation);
      if (onScreen) overOpen.current.add(id);
      else overOpen.current.delete(id);
      tell(
        ways,
        {
          ...{ id, title, text: body, icon: ICONS[kind] },
          ...{
            opens: { conversation },
            stays: !onScreen && kind === "question",
          },
          ...(question === undefined ? {} : { question }),
          ...(onScreen ? {} : { action: { label: "Open", run: open } }),
        },
        { open, onScreen },
      );
    }
  }, [workspace, ways, shown, here]);
  const count =
    workspace === undefined || !tabCount
      ? 0
      : needsYou(workspace.conversations);
  useEffect(() => {
    document.title = titleWith(count, NAME);
  }, [count]);
}
