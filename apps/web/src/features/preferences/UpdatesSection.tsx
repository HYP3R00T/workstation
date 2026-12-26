// Preferences › System › Updates: which releases this computer gets, the version with its update, and what of
// Workstation runs where.
import type { AboutInfo, UpdateCheck } from "@workstation/protocol";
import { shownVersion } from "@workstation/protocol/names";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  Button,
  Section,
  Segmented,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { request } from "@/lib/api.ts";
import { here } from "@/lib/here.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { version as ownVersion } from "../../../package.json";
import { newerText, useUpdate } from "./use-update.tsx";

/** None on code that no release has. */
const webVersion = shownVersion(ownVersion);

export function UpdatesSection() {
  const about = useFetched<AboutInfo>("/api/about").value;
  return (
    <Section title="Updates">
      <SettingsGroup>
        <Updates version={about?.version} />
        <Channel />
        <Fact title="Web" action={webVersion && <Mono>{webVersion}</Mono>}>
          Running in {here}.
        </Fact>
        <Fact
          title="Core"
          action={
            <Mono>
              {about === undefined
                ? "…"
                : (about.commit ?? about.version ?? "")}
            </Mono>
          }
        >
          {about === undefined
            ? "Asking Core…"
            : `${about.app === undefined ? `From a folder of code, on branch ${about.branch ?? "unknown"}` : `From ${about.app}`}, Node ${about.node}.`}
        </Fact>
      </SettingsGroup>
    </Section>
  );
}

function Mono({ children }: { children: string }) {
  return (
    <span className="font-mono text-xs text-muted-foreground">{children}</span>
  );
}

/** Which releases this computer gets: Stable or Dev. */
function Channel() {
  const preferences = usePreferences();
  const setting = settingDefinition("updates.channel");
  if (setting === undefined) return null;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      info={setting.description}
    >
      <Segmented
        label={setting.title}
        value={String(preferences.value("updates.channel"))}
        options={[
          { value: "stable", label: "Stable" },
          { value: "dev", label: "Dev" },
        ]}
        onChange={(next) => void preferences.set("updates.channel", next)}
      />
    </SettingsRow>
  );
}

/**
 * The version, whether there is a newer version (Core looks every hour; Check looks now), and Update: the app gets a
 * new version, which is tried first, and goes back by itself if it does not run well. The page reconnects by
 * itself after the restart.
 */
function Updates({ version }: { version: string | undefined }) {
  const fetched = useFetched<UpdateCheck>("/api/about/updates", 5000);
  const [check, setCheck] = useState<UpdateCheck>();
  const [busy, setBusy] = useState(false);
  const shown =
    check !== undefined && check.at > (fetched.value?.at ?? 0)
      ? { ...fetched.value, ...check }
      : fetched.value;
  const ask = async (path: string) => {
    setBusy(true);
    const answer = await request<UpdateCheck>("POST", path);
    setBusy(false);
    setCheck(
      answer.ok
        ? answer.value
        : { at: Date.now(), status: "unknown", message: answer.problem },
    );
    fetched.reload();
  };
  const reload = () => {
    setCheck(undefined);
    fetched.reload();
  };
  const update = useUpdate(shown, reload);
  const running = shown?.running === true;
  const last = shown?.last;
  const text = running
    ? "Getting the new version ready and trying it. Then Workstation restarts."
    : shown === undefined || shown.at === 0
      ? "Not checked yet."
      : shown.status === "current"
        ? (shown.message ?? "Up to date.")
        : shown.status === "behind"
          ? newerText(shown)
          : (shown.message ?? "Could not tell.");
  return (
    <Fact
      title={version === undefined ? "Updates" : `Version ${version}`}
      wide
      action={
        <span className="inline-flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={busy || running}
            onClick={() => void ask("/api/about/updates")}
          >
            <RefreshCwIcon className={busy ? "animate-spin" : undefined} />
            Check
          </Button>
          {update.buttons}
        </span>
      }
    >
      {update.problem ?? text}
      {update.dialog}
      {last === undefined || running
        ? null
        : ` Last update ${new Date(last.at).toLocaleString()}: ${last.ok ? "" : "failed. "}${last.detail}`}
    </Fact>
  );
}
