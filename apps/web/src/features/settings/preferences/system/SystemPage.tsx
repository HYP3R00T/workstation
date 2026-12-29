// Preferences › System, Workstation itself on this computer: what to do when agents run without protection, its version and updates, your name, starting at login, where
// it keeps what it makes and what agents may change there (Files), backups, which apps Open in uses, the log level and
// a report of a problem (Advanced).
import type { OpenApp } from "@workstation/protocol";
import {
  Button,
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { useOpenInApps } from "@/components/OpenIn.tsx";
import { reportProblem } from "@/components/ReportProblem.tsx";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { WholeLimits } from "@/components/settings/Limits.tsx";
import { UnfencedHelp, useUnfenced } from "@/components/Unfenced.tsx";
import { onCoreMachine } from "@/lib/same-machine.ts";
import { here } from "@/lib/window-words.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { BackupSection } from "./BackupSection.tsx";
import { FolderRow } from "./FolderRow.tsx";
import { LoginStartSection } from "./LoginStartSection.tsx";
import { UpdatesSection } from "./UpdatesSection.tsx";
import { YouSection } from "./YouSection.tsx";

export function SystemPage({ nickname }: { nickname: string | undefined }) {
  const unfenced = useUnfenced();
  return (
    <div className="flex flex-col gap-10 py-2">
      {unfenced === undefined ? null : (
        <Section title="Agents run without protection">
          <SettingsGroup className="px-4 py-3 text-sm">
            <UnfencedHelp help={unfenced} />
          </SettingsGroup>
        </Section>
      )}
      <UpdatesSection />
      <YouSection nickname={nickname} />
      <LoginStartSection />
      <Section title="Files" info="Where Workstation keeps what it makes.">
        <SettingsGroup>
          <FolderRow
            settingKey="workstation.folder"
            placeholder="~/Workstation"
            info="Your own folder: the coordinator's files, projects, outputs, settings, setup notes and conversations. Name it and keep it anywhere; track it with git or back it up. Only this computer remembers where it is. Takes effect when Core restarts."
          />
          <DeclaredRows
            keys={["workstation.versions", "undo.keep", "agents.wholeHome"]}
          />
        </SettingsGroup>
      </Section>
      <WholeLimits />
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
      <Section title="Advanced">
        <SettingsGroup>
          <DeclaredRows keys={["logging.level"]} />
          <SettingsRow
            label="Report a problem"
            info="Shows the version, the system and the last errors, without keys, folders and addresses. Nothing is sent: you read it and paste it into the form on GitHub."
          >
            <Button variant="outline" size="sm" onClick={reportProblem}>
              Show report
            </Button>
          </SettingsRow>
        </SettingsGroup>
      </Section>
    </div>
  );
}

/** Which terminal app or editor Open in uses: the first one Core found, until another is chosen. */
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
  // As Core chooses: the first one also when the chosen one is gone.
  const used = found.find((app) => app.id === value) ?? found[0];
  const items =
    used === undefined
      ? [{ value: "", label: apps === undefined ? "Looking…" : "None found" }]
      : found.map((app) => ({ value: app.id, label: app.name }));
  const label = kind === "terminal" ? "Terminal" : "Editor";
  return (
    <SettingsRow
      data-setting={key}
      label={label}
      info={
        kind === "terminal"
          ? "Opened by Open in terminal. Herdr shows the folder's space, or makes one."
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
        value={used?.id ?? ""}
        items={items}
        disabled={found.length === 0}
        onChange={(next) => void preferences.set(key, next)}
      />
    </SettingsRow>
  );
}
