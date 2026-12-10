// The Preferences page, shown in the main area; its categories are in the secondary sidebar (PreferencesNav). Each tab lists the settings declared for it; Keyboard and
// Agents & Providers have their own views. Tabs with nothing yet say what will live there.
import type { ProviderState } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button.tsx";
import { ScrollArea } from "@/components/ui/scroll-area.tsx";
import { AccountPanel } from "@/features/account/AccountPanel.tsx";
import { AppearanceTab } from "@/features/appearance/AppearanceTab.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { ModelsPanel } from "@/features/models/ModelsPanel.tsx";
import { KeyboardTab } from "./KeyboardTab.tsx";
import { TAB_ICONS } from "./PreferencesNav.tsx";
import { SettingRow } from "./SettingRow.tsx";
import { usePreferences } from "./use-preferences.tsx";

const COMING: Partial<Record<PreferenceTab, string>> = {
  general:
    "Startup, language and notifications will live here. Nothing to set yet.",
  studios:
    "Each studio's own settings, and which studios are installed, will live here once studios exist.",
  data: "Memory, conversation history, export and clearing data will live here.",
};

export function PreferencesPage({
  tab,
  onTab,
  onClose,
  providers,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  onClose: () => void;
  providers: ProviderState | undefined;
}) {
  const preferences = usePreferences();
  const settings = (SETTINGS as readonly SettingDefinition[]).filter(
    (setting) => setting.tab === tab && setting.custom !== true,
  );
  let body: ReactNode;
  if (tab === "keyboard") body = <KeyboardTab />;
  else if (tab === "appearance") body = <AppearanceTab />;
  else if (tab === "account") body = <AccountPanel />;
  else if (tab === "providers") {
    body = (
      <div className="-mx-4">
        <p className="px-4 text-xs text-muted-foreground">
          Connect a provider, then switch on the models you want in the model
          picker, or star them to list them first. Connecting adds none on its
          own.
        </p>
        <ModelsPanel state={providers} />
      </div>
    );
  } else {
    body = (
      <>
        {settings.map((setting) => (
          <SettingRow key={setting.key} setting={setting} />
        ))}
        {COMING[tab] !== undefined ? (
          <p className="py-4 text-sm text-muted-foreground">{COMING[tab]}</p>
        ) : null}
      </>
    );
  }
  const current = PREFERENCE_TABS.find((item) => item.id === tab);
  const Icon = TAB_ICONS[tab];
  return (
    <section aria-label="Preferences" className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <h1 className="text-sm font-medium">{current?.title}</h1>
        <span className="truncate text-xs text-muted-foreground">
          {current?.place === "machine"
            ? `Kept by ${LOCAL_MACHINE.name}'s Core`
            : "Kept in this browser only"}
        </span>
        <select
          aria-label="Preference category"
          value={tab}
          onChange={(event) => onTab(event.target.value as PreferenceTab)}
          className="ml-auto h-7 rounded-md border bg-background px-1.5 text-xs min-[901px]:hidden"
        >
          {PREFERENCE_TABS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close preferences"
          className="ml-auto max-[900px]:ml-0"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-3xl px-6 py-4">
          {preferences.error !== undefined && tab !== "keyboard" ? (
            <p role="alert" className="mb-2 text-xs text-destructive">
              {preferences.error}
            </p>
          ) : null}
          {body}
        </div>
      </ScrollArea>
    </section>
  );
}
