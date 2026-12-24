// Tells you about conversations while you look elsewhere: a desktop notification when one asks you something, fails
// or finishes while this tab is hidden, and a count in the tab title of what waits on you or failed. Both follow the
// notification settings on the Application page.
import type { ConversationInfo } from "@workstation/protocol";
import { useEffect, useRef } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { NAME } from "@/lib/dev.ts";
import { worded } from "@/lib/here.ts";
import { alertsFor, needsYou, type Seen, seenOf, titleWith } from "./alerts.ts";
import { usePreferences } from "./preferences.tsx";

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

export function useNotifications(
  conversations: readonly ConversationInfo[] | undefined,
) {
  const preferences = usePreferences();
  const desktop = preferences.value("notifications.desktop") === true;
  const tabCount = preferences.value("notifications.tabCount") !== false;
  const seen = useRef<Seen>(undefined);
  useEffect(() => {
    if (conversations === undefined) return;
    const alerts = alertsFor(seen.current, conversations);
    seen.current = seenOf(conversations);
    if (
      !desktop ||
      !document.hidden ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    for (const alert of alerts) {
      const note = new Notification(alert.title, {
        body: alert.body,
        tag: `conversation-${alert.id}`,
      });
      note.onclick = () => {
        window.focus();
        window.dispatchEvent(
          new CustomEvent("workstation:open-conversation", {
            detail: alert.id,
          }),
        );
        note.close();
      };
    }
  }, [conversations, desktop]);
  const count =
    conversations === undefined || !tabCount ? 0 : needsYou(conversations);
  useEffect(() => {
    document.title = titleWith(count, NAME);
  }, [count]);
}
