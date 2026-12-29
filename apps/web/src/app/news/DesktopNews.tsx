// What the desktop app and the page tell each other while it is open: whether another version of the app waits for
// it to open again (state/core/newer-page.ts), and whether to check spelling.
import type { AboutApp } from "@workstation/protocol";
import { useEffect } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { appIsNewer } from "@/state/core/newer-page.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";

export function DesktopNews() {
  const spelling = usePreferences().value("appearance.spellCheck") === true;
  useEffect(() => {
    desktopApp?.spelling?.(spelling).catch(() => {});
  }, [spelling]);
  useEffect(() => {
    const tell = ({ newer }: AboutApp) => appIsNewer(newer !== undefined);
    desktopApp?.about().then(tell, () => {});
    desktopApp?.onChange(tell);
  }, []);
  return null;
}
