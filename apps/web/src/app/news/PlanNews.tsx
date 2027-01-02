// Says when the Claude account in use is nearly full or at its limit, and which one answers now where Core switched.
import type { PlanNews as News } from "@workstation/protocol";
import { useEffect, useRef } from "react";
import { planNewsText } from "@/features/pages/activity/usage-text.ts";
import { tell, useWays } from "@/state/news/notifications.ts";
import { useShell } from "@/state/window/shell.ts";

/** The last news this browser told: a reload does not tell it again. */
const TOLD = "workstation.plan-news";

export function PlanNews({ news }: { news: News | undefined }) {
  const ways = useWays();
  const now = useShell();
  const shell = useRef(now);
  shell.current = now;
  useEffect(() => {
    if (ways === undefined || news === undefined) return;
    if (localStorage.getItem(TOLD) === news.id) return;
    localStorage.setItem(TOLD, news.id);
    const now = Date.now();
    // It started over since, such as overnight.
    if (news.resetsAt !== undefined && news.resetsAt <= now) return;
    const open = () => shell.current.selectActivity("activity");
    tell(
      ways,
      {
        id: "plan",
        ...planNewsText(news, now),
        icon: news.next === undefined ? "warning" : "info",
        stays: true,
        opens: "activity",
        action: { label: "Activity", run: open },
      },
      { open },
    );
  }, [news, ways]);
  return null;
}
