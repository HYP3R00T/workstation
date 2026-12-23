// Says once that a newer version of the desktop app is ready. Preferences, Application keeps saying it.
import { useEffect } from "react";
import { type AboutApp, desktopApp } from "@/lib/desktop-app.ts";
import { notify } from "@/state/notice.ts";

export function DesktopNews() {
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
