// Preferences › General, the machine's own page: where Workstation keeps what it makes (Folders), which apps Open in
// uses (Open in), the browsers signed in to this Core, this machine's coming features, and the log level and
// Durable's engine overrides (Advanced).
import type { OpenApp } from "@workstation/protocol";
import {
  Button,
  ComingSoonRow,
  Input,
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  Switch,
} from "@workstation/ui";
import { QrCodeIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useOpenInApps } from "@/components/OpenIn.tsx";
import { AccountPanel } from "@/features/account/AccountPanel.tsx";
import { onCoreMachine } from "@/lib/same-machine.ts";
import { DeclaredRows } from "./rows.tsx";
import { usePreferences } from "./use-preferences.tsx";

export function GeneralPage() {
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section title="Folders" info="Where Workstation keeps what it makes.">
        <SettingsGroup>
          <WorkstationFolder />
        </SettingsGroup>
      </Section>
      <Section
        title="Open in"
        info={`Used by Open in terminal and Open in editor. Found on this machine${onCoreMachine() ? "" : "; greyed out here, because this browser is on another device"}.`}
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
      <Section title="This machine">
        <SettingsGroup>
          <ComingSoonRow
            label="Machines"
            info="Rename this machine and see how to connect to it."
          />
          <ComingSoonRow
            label="Connect another device"
            info="The address to use, such as a Tailscale name, and a sign-in link or QR code."
            preview={
              <Button variant="outline" size="sm">
                <QrCodeIcon />
                Show QR code
              </Button>
            }
          />
          <ComingSoonRow
            label="Proxy"
            info="Until then, Core follows the standard HTTPS_PROXY variable."
            preview={
              <Input
                aria-label="Proxy"
                placeholder="http://proxy:3128"
                className="h-8"
              />
            }
          />
          <ComingSoonRow
            label="Co-Authored-By line"
            info="Adds the model that did the work to agents' commit messages. On by default."
            preview={<Switch aria-label="Co-Authored-By line" checked />}
          />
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

/** The owner's folder: typed, saved when the box loses focus with a changed value; used from the next start. */
function WorkstationFolder() {
  const preferences = usePreferences();
  const value = String(preferences.value("workstation.folder") ?? "");
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <SettingsRow
      data-setting="workstation.folder"
      label="Workstation folder"
      htmlFor="setting-workstation.folder"
      info="Your own folder: the coordinator's files, projects, outputs, settings, setup notes and conversations. Name it and keep it anywhere; track it with git or back it up. Only this computer remembers where it is. Takes effect when Core restarts."
    >
      <Input
        id="setting-workstation.folder"
        value={draft}
        spellCheck={false}
        placeholder="~/Workstation"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const next = draft.trim();
          if (next !== value)
            void preferences.set(
              "workstation.folder",
              next === "" ? null : next,
            );
        }}
        className="h-8 font-mono text-xs"
      />
    </SettingsRow>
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
