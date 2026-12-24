// Preferences › Application, the app itself in this browser: what reaches you (Notifications), the screen while agents
// work, and a way into About, which names the version of the page and of Core.
import type { AboutInfo } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import { IconButton, Section, SettingsGroup } from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { DeclaredRows, Fact } from "@/components/settings/DeclaredRows.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { version as webVersion } from "../../../package.json";
import { DesktopSection } from "./DesktopSection.tsx";

export function ApplicationPage({
  onTab,
}: {
  onTab: (tab: PreferenceTab) => void;
}) {
  const about = useFetched<AboutInfo>("/api/about").value;
  const core =
    about === undefined
      ? "…"
      : [about.version, about.commit].filter(Boolean).join(" · ");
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
            {`Web ${webVersion}, Core ${core}. Updates, credits and licences.`}
          </Fact>
        </SettingsGroup>
      </Section>
    </div>
  );
}
