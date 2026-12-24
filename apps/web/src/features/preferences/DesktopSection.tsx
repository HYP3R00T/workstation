// Preferences › Application › Desktop app: only in the desktop app, on the owner's own Workstation.
import type { AboutApp } from "@workstation/protocol";
import { shownVersion } from "@workstation/protocol/names";
import {
  Button,
  Section,
  SettingsGroup,
  SettingsRow,
  Switch,
} from "@workstation/ui";
import { RotateCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { desktopApp } from "@/lib/desktop-app.ts";

export function DesktopSection() {
  const [about, setAbout] = useState<AboutApp>();
  useEffect(() => {
    // It refuses a preview's page, which has no say in the app.
    desktopApp?.about().then(setAbout, () => {});
    desktopApp?.onChange(setAbout);
  }, []);
  if (desktopApp === undefined || about === undefined) return null;
  const app = desktopApp;
  const { acceleration, newer } = about;
  const version = shownVersion(about.version);
  const waits = newer !== undefined || acceleration.now !== acceleration.next;
  return (
    <Section title="Desktop app">
      <SettingsGroup>
        <Fact
          title={version === undefined ? "This app" : `Version ${version}`}
          action={
            waits ? (
              <Button size="sm" onClick={() => void app.startAgain()}>
                <RotateCwIcon />
                Open again
              </Button>
            ) : undefined
          }
        >
          {newer !== undefined
            ? `${shownVersion(newer) ?? "A newer one"} is ready, and opens next time.`
            : waits
              ? "The change below needs the app to open again."
              : "Up to date with Workstation."}
        </Fact>
        <SettingsRow
          label="Draw with the graphics card"
          htmlFor="desktop-acceleration"
          info="Uses less of the processor on pages that move a lot, and about 100 MB more memory."
        >
          <Switch
            id="desktop-acceleration"
            checked={acceleration.next}
            onCheckedChange={(on) => void app.accelerate(on).then(setAbout)}
          />
        </SettingsRow>
      </SettingsGroup>
    </Section>
  );
}
