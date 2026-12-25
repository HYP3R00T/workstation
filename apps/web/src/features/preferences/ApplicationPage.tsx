// Preferences › Application, the app itself in this browser: what reaches you (Notifications), the screen while agents
// work, and the desktop app.
import { Section, SettingsGroup } from "@workstation/ui";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { DesktopSection } from "./DesktopSection.tsx";

export function ApplicationPage() {
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section title="Notifications">
        <SettingsGroup>
          <DeclaredRows
            keys={[
              "notifications.inApp",
              "notifications.desktop",
              "notifications.tabCount",
            ]}
          />
        </SettingsGroup>
      </Section>
      <Section title="While agents work">
        <SettingsGroup>
          <DeclaredRows keys={["application.keepAwake"]} />
        </SettingsGroup>
      </Section>
      <DesktopSection />
    </div>
  );
}
