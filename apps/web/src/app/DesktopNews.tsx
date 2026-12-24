// What the desktop app and the page tell each other while it is open: that another version of the app is ready, said once
// (Preferences, Application keeps saying it), and whether to check spelling.
import type { AboutApp } from "@workstation/protocol";
import { useEffect } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { notify } from "@/state/notice.ts";
import { usePreferences } from "@/state/preferences.tsx";

export function DesktopNews() {
  const spelling = usePreferences().value("appearance.spellCheck") === true;
  useEffect(() => {
    // It refuses a preview's page, which has no say in the app.
    desktopApp?.spelling?.(spelling).catch(() => {});
  }, [spelling]);
  useEffect(() => {
    let said: string | undefined;
    const tell = ({ newer }: AboutApp) => {
      if (newer === undefined || newer === said) return;
      said = newer;
      notify({
        // Not "a new version": going back brings the one from before.
        text: "The desktop app changed with Workstation.",
        action: {
          label: "Open again",
          run: () => void desktopApp?.startAgain(),
        },
      });
    };
    desktopApp?.about().then(tell, () => {});
    desktopApp?.onChange(tell);
  }, []);
  return null;
}
