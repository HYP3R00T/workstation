// What the desktop app and the page tell each other while it is open: which version of the app waits for it to open
// again (NewVersion.tsx says so), and whether to check spelling.
import type { AboutApp } from "@workstation/protocol";
import { useEffect } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { createStore } from "@/lib/store.ts";
import { usePreferences } from "@/state/preferences.tsx";

/** Whether another version of the desktop app is ready. */
export const newerApp = createStore(false);

export function DesktopNews() {
  const spelling = usePreferences().value("appearance.spellCheck") === true;
  useEffect(() => {
    desktopApp?.spelling?.(spelling).catch(() => {});
  }, [spelling]);
  useEffect(() => {
    const tell = ({ newer }: AboutApp) => newerApp.set(newer !== undefined);
    desktopApp?.about().then(tell, () => {});
    desktopApp?.onChange(tell);
  }, []);
  return null;
}
