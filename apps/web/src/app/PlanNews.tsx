// Says when the Claude account in use is nearly full or at its limit, and which one answers now where Core switched.
import type { PlanNews as News } from "@workstation/protocol";
import { useEffect, useRef } from "react";
import { planNewsText } from "@/features/usage/usage-text.ts";
import { readSubscriptions } from "@/state/machine.ts";
import { useClaudeAccount } from "@/state/mode.ts";
import { tell, useWays } from "@/state/notifications.ts";
import { useShell } from "@/state/shell.ts";

/** The last news this browser told: a reload does not tell it again. */
const TOLD = "workstation.plan-news";

export function PlanNews({ news }: { news: News | undefined }) {
  const ways = useWays();
  const now = useShell();
  const shell = useRef(now);
  shell.current = now;
  const { account } = useClaudeAccount();
  const id = news?.id;
  // What the page shows of the plans is older than the news, or another account's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: both ask for a fresh read.
  useEffect(() => void readSubscriptions(), [id, account]);
  useEffect(() => {
    if (ways === undefined || news === undefined) return;
    if (localStorage.getItem(TOLD) === news.id) return;
    localStorage.setItem(TOLD, news.id);
    const now = Date.now();
    // It started over since, such as overnight.
    if (news.resetsAt !== undefined && news.resetsAt <= now) return;
    const open = () => shell.current.selectActivity("usage");
    tell(
      ways,
      {
        id: "plan",
        ...planNewsText(news, now),
        icon: news.next === undefined ? "warning" : "info",
        stays: true,
        action: { label: "Usage", run: open },
      },
      { open },
    );
  }, [news, ways]);
  return null;
}
