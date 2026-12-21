// Keeps the screen on while an agent works, when the Application page's "Keep the screen awake" is on. The browser's
// wake lock holds only while this tab is visible and drops when it is hidden, so it is asked for again on return.
import type { ConversationInfo } from "@workstation/protocol";
import { useEffect } from "react";
import { runState } from "@/features/conversations/run-state.ts";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";

export function useKeepAwake(
  conversations: readonly ConversationInfo[] | undefined,
) {
  const on = usePreferences().value("application.keepAwake") === true;
  const working =
    conversations?.some(
      (conversation) => runState(conversation, false).kind === "working",
    ) === true;
  const wanted = on && working;
  useEffect(() => {
    if (!wanted || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    const ask = async () => {
      if (done || document.hidden || (lock !== undefined && !lock.released))
        return;
      lock = await navigator.wakeLock.request("screen").catch(() => undefined);
      if (done) void lock?.release();
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [wanted]);
}
