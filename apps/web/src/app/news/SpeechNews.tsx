// Says when the speech model for dictation is downloaded, or why it is not: nobody waits for it on its page.
import { useEffect, useRef } from "react";
import { DOWNLOADING, useMedia } from "@/state/core/media.ts";
import { speechNews } from "@/state/core/speech-news.ts";
import { tell, useWays } from "@/state/news/notifications.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { revealSetting } from "@/state/settings/reveal.ts";
import { useShell } from "@/state/window/shell.ts";

export function SpeechNews() {
  const speech = useMedia()?.builtIn;
  const ways = useWays();
  const preferences = usePreferences();
  const shell = useShell();
  const now = useRef({ preferences, shell });
  now.current = { preferences, shell };
  useEffect(() => {
    if (speech === undefined || ways === undefined) return;
    if (speech.getting !== undefined)
      return localStorage.setItem(DOWNLOADING, "yes");
    // Kept over a reload. Who cancels it takes it away.
    if (localStorage.getItem(DOWNLOADING) === null) return;
    localStorage.removeItem(DOWNLOADING);
    const on = now.current.preferences.value("dictation.on") === true;
    const news = speechNews(speech, on);
    if (news === undefined) return;
    const { left, ...said } = news;
    const open = () => {
      now.current.shell.openPreferences("providers");
      revealSetting("dictation.on");
    };
    tell(
      ways,
      {
        ...said,
        id: "speech-model",
        opens: "dictation",
        stays: left !== undefined,
        ...(left === undefined
          ? {}
          : {
              action:
                left === "settings"
                  ? { label: "Preferences", run: open }
                  : {
                      label: "Switch on",
                      run: () =>
                        void now.current.preferences.set("dictation.on", true),
                    },
            }),
      },
      { open },
    );
  }, [speech, ways]);
  return null;
}
