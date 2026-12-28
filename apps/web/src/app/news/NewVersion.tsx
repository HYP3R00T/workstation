// After Workstation moved to another version, while this window still shows the one from before: the page, or the desktop
// app around it. Either goes by itself once nothing gets lost (state/core/newer-page.ts). Until then it is a
// notification, and stays under the bell (Notices.tsx) until it is done or cleared.
import { useEffect } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { newerApp, newerPage, openNewer } from "@/state/core/newer-page.ts";
import { takeBack } from "@/state/news/notice.ts";
import { unlist } from "@/state/news/notice-list.ts";
import { tell, useWays } from "@/state/news/notifications.ts";

/** Opens what is there now. The app opens the page anew too. */
export const moveToNewer = (app: boolean): void =>
  app ? void desktopApp?.startAgain() : openNewer();

/** Which of the two is from before. */
export const useNewer = () => ({ page: newerPage.use(), app: newerApp.use() });

const NEWS = "new-version";

export function VersionNews() {
  const { page, app } = useNewer();
  const ways = useWays();
  useEffect(() => {
    if (ways === undefined) return;
    if (!page && !app) {
      unlist([NEWS]);
      return takeBack(NEWS);
    }
    tell(ways, {
      id: NEWS,
      title: "Workstation was updated",
      text: `${app ? "Restart the desktop app" : "Reload"} to finish. The text in the message box is kept. Attached files and what you typed elsewhere are lost.`,
      icon: "info",
      stays: true,
      opens: "restart",
      action: {
        label: app ? "Restart" : "Reload",
        run: () => moveToNewer(app),
      },
    });
  }, [page, app, ways]);
  return null;
}
