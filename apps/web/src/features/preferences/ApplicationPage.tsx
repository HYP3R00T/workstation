// Preferences › Application, the app itself in this browser: what reaches you (Notifications), the screen while agents
// work, and a way into About, with the version.
import type { AboutInfo } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import { IconButton, Section, SettingsGroup } from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { DeclaredRows, Fact } from "@/components/settings/DeclaredRows.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { DesktopSection } from "./DesktopSection.tsx";

export function ApplicationPage({
  onTab,
}: {
  onTab: (tab: PreferenceTab) => void;
}) {
  const about = useFetched<AboutInfo>("/api/about").value;
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section title="Notifications">
        <SettingsGroup>
          <DeclaredRows
            keys={["notifications.desktop", "notifications.tabCount"]}
          />
        </SettingsGroup>
      </Section>
      <Section title="While agents work">
        <SettingsGroup>
          <DeclaredRows keys={["application.keepAwake"]} />
        </SettingsGroup>
      </Section>
      <DesktopSection />
      <Section title="About">
        <SettingsGroup>
          <Fact
            title="About Workstation"
            action={
              <IconButton label="Open About" onClick={() => onTab("about")}>
                <ChevronRightIcon />
              </IconButton>
            }
          >
            {`${about?.version === undefined ? "" : `Version ${about.version}. `}Updates, credits and licences.`}
          </Fact>
        </SettingsGroup>
      </Section>
    </div>
  );
}
