// Preferences › General, the machine's own page: where Workstation keeps what it makes (Folders), starting at login, backups (Backup), which apps Open in
// uses (Open in), the browsers signed in to this Core, and the log level and
// Durable's engine overrides (Advanced).
import type { OpenApp } from "@workstation/protocol";
import {
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { useOpenInApps } from "@/components/OpenIn.tsx";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { AccountPanel } from "@/features/account/AccountPanel.tsx";
import { here } from "@/lib/here.ts";
import { onCoreMachine } from "@/lib/same-machine.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { BackupSection } from "./BackupSection.tsx";
import { FolderRow } from "./FolderRow.tsx";
import { LoginStartSection } from "./LoginStartSection.tsx";

export function GeneralPage() {
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section title="Folders" info="Where Workstation keeps what it makes.">
        <SettingsGroup>
          <FolderRow
            settingKey="workstation.folder"
            placeholder="~/Workstation"
            info="Your own folder: the coordinator's files, projects, outputs, settings, setup notes and conversations. Name it and keep it anywhere; track it with git or back it up. Only this computer remembers where it is. Takes effect when Core restarts."
          />
          <DeclaredRows keys={["workstation.versions"]} />
        </SettingsGroup>
      </Section>
      <LoginStartSection />
      <BackupSection />
      <Section
        title="Open in"
        info={`Used by Open in terminal and Open in editor. Found on this machine${onCoreMachine() ? "" : `; greyed out here, because ${here} is on another device`}.`}
      >
        <SettingsGroup>
          <OpenInRow kind="terminal" />
          <OpenInRow kind="editor" />
        </SettingsGroup>
      </Section>
      <Section
        title="Signed-in browsers"
        info="Browsers and devices signed in to this Core."
      >
        <SettingsGroup className="py-1">
          <AccountPanel />
        </SettingsGroup>
      </Section>
      <Section title="Advanced">
        <SettingsGroup>
          <DeclaredRows keys={["logging.level", "engine.overrides"]} />
        </SettingsGroup>
      </Section>
    </div>
  );
}

const FIRST = "__first__";

/** Which terminal app or editor Open in uses: one Core found, or the first found. */
function OpenInRow({ kind }: { kind: "terminal" | "editor" }) {
  const preferences = usePreferences();
  const apps = useOpenInApps();
  const key = kind === "terminal" ? "openIn.terminal" : "openIn.editor";
  const value = String(preferences.value(key) ?? "");
  const found: OpenApp[] =
    apps === undefined
      ? []
      : kind === "terminal"
        ? apps.terminals
        : apps.editors;
  const first = found[0];
  const items = [
    {
      value: FIRST,
      label:
        first === undefined
          ? apps === undefined
            ? "Looking…"
            : "None found"
          : `First found (${first.name})`,
    },
    ...found.map((app) => ({
      value: app.id,
      label:
        app.inTerminal === true ? `${app.name} (in the terminal)` : app.name,
    })),
  ];
  const label = kind === "terminal" ? "Terminal" : "Editor";
  return (
    <SettingsRow
      data-setting={key}
      label={label}
      info={
        kind === "terminal"
          ? "Opened by Open in terminal."
          : "Opened by Open in editor. Editors that run in a terminal open in the terminal above."
      }
      {...(found.length === 0 && apps !== undefined
        ? {
            hint:
              kind === "terminal"
                ? "No terminal app was found on this machine's PATH."
                : "No editor was found on this machine's PATH.",
          }
        : {})}
    >
      <SettingSelect
        label={label}
        value={value === "" ? FIRST : value}
        items={items}
        disabled={found.length === 0}
        onChange={(next) =>
          void preferences.set(key, next === FIRST ? null : next)
        }
      />
    </SettingsRow>
  );
}
