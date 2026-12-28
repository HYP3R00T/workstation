// Preferences › Behaviour, how the app you look at acts: what reaches you (Notifications), how you type (Typing), what
// opens and whether the screen stays on (Window), and the desktop app.
import type { SettingKey } from "@workstation/protocol/settings";
import { Section, SettingsGroup } from "@workstation/ui";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { DesktopSection } from "./DesktopSection.tsx";

const SECTIONS: readonly { title: string; keys: readonly SettingKey[] }[] = [
  {
    title: "Notifications",
    keys: [
      "notifications.inApp",
      "notifications.desktop",
      "notifications.tabCount",
    ],
  },
  {
    title: "Typing",
    keys: [
      "appearance.sendWith",
      "appearance.spellCheck",
      "appearance.composerHint",
      "application.askButtons",
    ],
  },
  {
    title: "Window",
    keys: ["appearance.openAtStart", "application.keepAwake"],
  },
];

export function BehaviourPage() {
  return (
    <div className="flex flex-col gap-10 py-2">
      {SECTIONS.map(({ title, keys }) => (
        <Section key={title} title={title}>
          <SettingsGroup>
            <DeclaredRows keys={keys} />
          </SettingsGroup>
        </Section>
      ))}
      <DesktopSection />
    </div>
  );
}
