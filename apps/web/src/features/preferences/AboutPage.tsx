// Preferences › About: what Workstation is, credit to pi, what the app is built with, and the licence of every package Core
// and the app run on. Nothing is set here: the version and its updates are under System.

import type { AboutInfo, Licence } from "@workstation/protocol";
import {
  Badge,
  Button,
  FilterBox,
  Hint,
  Section,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { ExternalLinkIcon } from "lucide-react";
import { version as reactVersion, useState } from "react";
import { Logo } from "@/components/Logo.tsx";
import { Fact } from "@/components/settings/DeclaredRows.tsx";
import { read } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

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

export function AboutPage() {
  const about = useFetched<AboutInfo>("/api/about").value;
  return (
    <div className="flex flex-col gap-10 py-2">
      <header className="flex items-center gap-4">
        <Logo size={48} />
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            Workstation
            <Hint
              label="It changes often and things will break. Do not depend on it yet."
              render={<Badge variant="secondary" />}
            >
              Alpha
            </Hint>
          </h2>
          <p className="text-sm text-muted-foreground">
            One place for your agents, projects and studios.
          </p>
        </div>
      </header>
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
