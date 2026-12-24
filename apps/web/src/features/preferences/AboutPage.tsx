// Preferences › About, the page Preferences opens on: which releases this computer gets, the version with its update,
// what the agents run on (changed on Runs on), Core and the fence, credit to pi, what the app is built with, and the
// licence of every package Core and the app run on.

import type { AboutInfo, Licence, UpdateCheck } from "@workstation/protocol";
import { shownVersion } from "@workstation/protocol/names";
import {
  type PreferenceTab,
  type SettingDefinition,
  settingDefinition,
} from "@workstation/protocol/settings";
import {
  Button,
  FilterBox,
  IconButton,
  InfoTip,
  Section,
  Segmented,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import {
  ChevronRightIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
} from "lucide-react";
import { version as reactVersion, useState } from "react";
import { Logo } from "@/components/Logo.tsx";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { read, request } from "@/lib/api.ts";
import { here } from "@/lib/here.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { version as ownVersion } from "../../../package.json";
import { Previews } from "./Previews.tsx";
import { useTrial } from "./use-trial.tsx";
import { newerText, useUpdate } from "./use-update.tsx";

/** None on code that no release has. */
const webVersion = shownVersion(ownVersion);

const PI_REPO = "https://github.com/earendil-works/pi";

/** What the app is built on, by what each is for; every one is a dependency of this checkout. */
const BUILT_WITH: readonly { name: string; role: string }[] = [
  { name: "pi: ai, durable, codemode", role: "Models, sessions, tools" },
  { name: `React ${reactVersion.split(".")[0]}`, role: "Interface" },
  { name: "Base UI and shadcn", role: "Components" },
  { name: "Tailwind CSS 4", role: "Styles" },
  { name: "Shiki", role: "Code highlighting" },
  { name: "xterm.js", role: "Terminals" },
  { name: "Lucide", role: "Icons" },
  {
    name: "Geist, Inter, IBM Plex, JetBrains Mono and more",
    role: "Type, through Fontsource (SIL Open Font Licence)",
  },
];

export function AboutPage({ onTab }: { onTab: (tab: PreferenceTab) => void }) {
  const onClaudeCode = useOnClaudeCode();
  const about = useFetched<AboutInfo>("/api/about").value;
  return (
    <div className="flex flex-col gap-10 py-2">
      <header className="flex flex-wrap items-center gap-4">
        <Logo size={48} />
        <div className="min-w-48 flex-1">
          <h2 className="text-xl font-semibold">Workstation</h2>
          <p className="text-sm text-muted-foreground">
            One place for your agents, projects and studios.
          </p>
        </div>
        <Channel />
      </header>
      <Section title="Version">
        <SettingsGroup>
          <Updates version={about?.version} />
          <Fact
            title="Runs on"
            action={
              <IconButton
                label="Change what agents run on"
                onClick={() => onTab("runson")}
              >
                <ChevronRightIcon />
              </IconButton>
            }
          >
            {onClaudeCode ? "Claude Code" : "pi"}
          </Fact>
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
          <Fact
            title="Fence"
            action={
              <Mono>
                {about === undefined ? "…" : about.unfenced ? "Off" : "On"}
              </Mono>
            }
          >
            {about?.unfenced
              ? `Agents could answer for you: ${about.unfenced}.`
              : "Agents cannot reach your keys or answer for you."}
          </Fact>
        </SettingsGroup>
      </Section>
      <Previews />
      <Section
        title="Built on pi"
        info={
          <>
            Workstation's agents, sessions and tools run on pi by Mario Zechner
            and Earendil Works: pi-ai for the models, pi-durable for
            conversations that survive restarts, pi-codemode for scripts. MIT
            licence.
          </>
        }
      >
        <SettingsGroup>
          <Fact
            title={`pi ${about?.pi ?? ""}`.trim()}
            action={
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={
                  <a href={PI_REPO} target="_blank" rel="noopener noreferrer" />
                }
              >
                <ExternalLinkIcon />
                pi on GitHub
              </Button>
            }
          >
            The engine underneath: thank you.
          </Fact>
        </SettingsGroup>
      </Section>
      <Section title="Built with">
        <SettingsGroup>
          {BUILT_WITH.map((item) => (
            <SettingsRow key={item.name} label={item.name} hint={item.role} />
          ))}
        </SettingsGroup>
      </Section>
      <Section
        title="Photography"
        info="Free to use under the Unsplash License; credited with thanks."
      >
        <SettingsGroup>
          <Fact
            title="Sand, Home's default picture"
            action={
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={
                  <a
                    href="https://unsplash.com/photos/RCAhiGJsUUE"
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <ExternalLinkIcon />
                Unsplash
              </Button>
            }
          >
            Black sand at Karekare, New Zealand, by Adrien Olichon.
          </Fact>
        </SettingsGroup>
      </Section>
      <Section
        foldId="licences"
        startOpen={false}
        title="Open-source licences"
        info="Every package Workstation runs on, and its licence."
      >
        <Licences />
      </Section>
    </div>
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
  const setting: SettingDefinition | undefined =
    settingDefinition("updates.channel");
  if (setting?.type !== "enum") return null;
  return (
    <div className="flex items-center gap-2" data-setting={setting.key}>
      <InfoTip label={`About ${setting.title}`} title={setting.title}>
        {setting.description}
      </InfoTip>
      <Segmented
        label={setting.title}
        value={String(preferences.value("updates.channel"))}
        options={setting.options.map(({ value, label }) => ({
          value,
          label: `${label} releases`,
        }))}
        onChange={(next) => void preferences.set("updates.channel", next)}
      />
    </div>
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
  const trial = useTrial(shown, reload);
  const update = useUpdate(shown, reload);
  const running = shown?.running === true;
  if (shown?.trial !== undefined)
    return (
      <Fact title="Trial" action={trial.buttons}>
        {running
          ? "Going back. Workstation restarts."
          : (trial.problem ??
            `You are trying ${shown.trial.commit}: ${shown.trial.subject}`)}
        {trial.dialog}
      </Fact>
    );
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

/** The licence list, read when first shown, searchable by name or licence. */
function Licences() {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [list, setList] = useState<Licence[] | string>();
  const show = async () => {
    setOpen(true);
    if (list !== undefined) return;
    const found = await read<{ licences: Licence[] }>("/api/licences");
    setList(found?.licences ?? "Core could not list them.");
  };
  if (!open)
    return (
      <SettingsGroup>
        <Fact
          title="Licences"
          action={
            <Button variant="outline" size="sm" onClick={() => void show()}>
              Show all
            </Button>
          }
        >
          Name, version and licence of each package, searchable.
        </Fact>
      </SettingsGroup>
    );
  const needle = filter.trim().toLowerCase();
  const shown =
    typeof list === "object"
      ? list.filter(
          (item) =>
            needle === "" ||
            item.name.toLowerCase().includes(needle) ||
            item.licence.toLowerCase().includes(needle),
        )
      : [];
  return (
    <div className="flex flex-col gap-3">
      <FilterBox label="Find a package" value={filter} onChange={setFilter} />
      {list === undefined ? (
        <p className="text-sm text-muted-foreground">Reading…</p>
      ) : typeof list === "string" ? (
        <p className="text-sm text-destructive">{list}</p>
      ) : (
        <SettingsGroup>
          <p className="px-4 pt-3 text-xs text-muted-foreground">
            {shown.length} of {list.length} packages
          </p>
          <ul className="max-h-96 overflow-y-auto px-2 pb-2">
            {shown.map((item) => (
              <li
                key={`${item.name}@${item.licence}`}
                className="flex h-8 items-center gap-3 rounded-md px-2 text-sm hover:bg-muted/60"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-xs">
                  {item.homepage === undefined ? (
                    item.name
                  ) : (
                    <a
                      href={item.homepage}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {item.name}
                    </a>
                  )}
                </span>
                <span className="shrink-0 truncate text-xs text-muted-foreground">
                  {item.versions.join(", ")}
                </span>
                <span className="w-28 shrink-0 truncate text-right text-xs">
                  {item.licence}
                </span>
              </li>
            ))}
          </ul>
        </SettingsGroup>
      )}
    </div>
  );
}
