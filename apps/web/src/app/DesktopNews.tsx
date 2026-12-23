// What the desktop app and the page tell each other while it is open: that a newer version of the app is ready, said once
// (Preferences, Application keeps saying it), and whether to check spelling.
import { useEffect } from "react";
import { type AboutApp, desktopApp } from "@/lib/desktop-app.ts";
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
        text: "A new version of the desktop app is ready.",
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
