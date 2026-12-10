// The Preferences page, shown in the main area; its categories are in the secondary sidebar (PreferencesNav). Each tab lists the settings declared for it; Keyboard and
// Agents & Providers have their own views. Tabs with nothing yet say what will live there.
import type { ProviderState } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button.tsx";
import { ScrollArea } from "@/components/ui/scroll-area.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { AccountPanel } from "@/features/account/AccountPanel.tsx";
import { AppearanceTab } from "@/features/appearance/AppearanceTab.tsx";
import type { Status } from "@/features/chat/use-conversation.ts";
import { MachineTabs } from "@/features/machines/MachineTabs.tsx";
import { usePreferenceMachine } from "@/features/machines/preference-machine.ts";
import { ModelsPanel } from "@/features/models/ModelsPanel.tsx";
import { KeyboardTab } from "./KeyboardTab.tsx";
import { PLACE_TITLES, TAB_ICONS } from "./PreferencesNav.tsx";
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
  status,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  onClose: () => void;
  providers: ProviderState | undefined;
  status: Status;
}) {
  const preferences = usePreferences();
  const [machine, setMachine] = usePreferenceMachine();
  const settings = (SETTINGS as readonly SettingDefinition[]).filter(
    (setting) => setting.tab === tab && setting.custom !== true,
  );
  let body: ReactNode;
  if (tab === "keyboard") body = <KeyboardTab />;
  else if (tab === "appearance") body = <AppearanceTab />;
  else if (tab === "account") body = <AccountPanel />;
  else if (tab === "providers") {
    body = <ModelsPanel state={providers} />;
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
      <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4 max-[900px]:pl-2">
        {/* On a narrow window the categories are in a drawer, so the way out sits here. */}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close preferences"
          className="min-[901px]:hidden"
          onClick={onClose}
        >
          <ArrowLeftIcon />
        </Button>
        {/* On a narrow window the category menu on the right names the page. */}
        <Icon className="size-4 shrink-0 text-muted-foreground max-[900px]:hidden" />
        <h1 className="truncate text-sm font-medium max-[900px]:sr-only">
          {current?.title}
        </h1>
        {current?.place === "machine" ? null : (
          <span className="truncate text-xs text-muted-foreground max-[900px]:hidden">
            {PLACE_TITLES.client.hint}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {current?.place === "machine" ? (
            <MachineTabs
              machine={machine}
              onMachine={setMachine}
              status={status}
            />
          ) : null}
          <Select
            items={PREFERENCE_TABS.map((item) => ({
              value: item.id,
              label: item.title,
            }))}
            value={tab}
            onValueChange={(next) => {
              if (next !== null) onTab(next as PreferenceTab);
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="Preference category"
              className="min-[901px]:hidden"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {PREFERENCE_TABS.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {preferences.error !== undefined && tab !== "keyboard" ? (
        <p role="alert" className="px-6 pt-3 text-xs text-destructive">
          {preferences.error}
        </p>
      ) : null}
      {tab === "providers" ? (
        // Its columns scroll on their own, so the page itself does not.
        <div className="min-h-0 flex-1 px-6 pt-2 pb-5 max-[900px]:px-4">
          {body}
        </div>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="px-6 py-4 max-[900px]:px-4">{body}</div>
        </ScrollArea>
      )}
    </section>
  );
}
