// The Preferences page, shown in the main area; its categories are in the secondary sidebar (PreferencesNav). Each tab lists the settings declared for it; Keyboard and
// Agents & Providers have their own views. Tabs with nothing yet say what will live there.
import type { CoordinatorProfile, ProviderState } from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import {
  Button,
  ControlButton,
  Hint,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsGroup,
} from "@workstation/ui";
import { ArrowLeftIcon, MonitorIcon, RotateCcwIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { SCOPES } from "@/components/scopes.tsx";
import { AccountPanel } from "@/features/account/AccountPanel.tsx";
import { AppearanceTab } from "@/features/appearance/AppearanceTab.tsx";
import type { Status } from "@/features/chat/use-conversation.ts";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { CoordinatorPreferences } from "@/features/coordinator/CoordinatorPreferences.tsx";
import { MachineTabs } from "@/features/machines/MachineTabs.tsx";
import { usePreferenceMachine } from "@/features/machines/preference-machine.ts";
import { ModelsPanel } from "@/features/models/ModelsPanel.tsx";
import { CodeModePage, ContextPage } from "./AdvancedPages.tsx";
import { AgentsPage } from "./AgentsPage.tsx";
import { InstructionsPage } from "./InstructionsPage.tsx";
import { KeyboardTab } from "./KeyboardTab.tsx";
import { PAGE_WIDTH, PageWidth } from "./layout.tsx";
import { TAB_ICONS } from "./PreferencesNav.tsx";
import { SecretsPage } from "./SecretsPage.tsx";
import { SettingRow } from "./SettingRow.tsx";
import { SkillsPage } from "./SkillsPage.tsx";
import { StudiosPage } from "./StudiosPage.tsx";
import { ToolsPage } from "./ToolsPage.tsx";
import { UsagePage } from "./UsagePage.tsx";
import { usePreferences } from "./use-preferences.tsx";

export function PreferencesPage({
  tab,
  onTab,
  onClose,
  providers,
  status,
  coordinator,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  onClose: () => void;
  providers: ProviderState | undefined;
  status: Status;
  coordinator: CoordinatorProfile | undefined;
}) {
  const preferences = usePreferences();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [machine, setMachine] = usePreferenceMachine();
  const settings = (SETTINGS as readonly SettingDefinition[]).filter(
    (setting) => setting.tab === tab && setting.custom !== true,
  );
  let body: ReactNode;
  if (tab === "keyboard") body = <KeyboardTab />;
  else if (tab === "appearance")
    body = (
      <div className="flex flex-col gap-6">
        <AppearanceTab />
        <SettingsGroup>
          {settings.map((setting) => (
            <SettingRow key={setting.key} setting={setting} />
          ))}
        </SettingsGroup>
      </div>
    );
  else if (tab === "account") body = <AccountPanel />;
  else if (tab === "coordinator")
    body = <CoordinatorPreferences profile={coordinator} />;
  else if (tab === "providers") {
    body = <ModelsPanel state={providers} />;
  } else {
    body = (
      <SettingsGroup>
        {settings.map((setting) => (
          <SettingRow key={setting.key} setting={setting} />
        ))}
      </SettingsGroup>
    );
  }
  if (tab === "tools") body = <ToolsPage />;
  else if (tab === "skills") body = <SkillsPage />;
  else if (tab === "agentdefs") body = <AgentsPage />;
  else if (tab === "instructions") body = <InstructionsPage onTab={onTab} />;
  else if (tab === "context") body = <ContextPage onTab={onTab} />;
  else if (tab === "codemode") body = <CodeModePage />;
  else if (tab === "secrets") body = <SecretsPage />;
  else if (tab === "usage") body = <UsagePage />;
  else if (tab === "studios") body = <StudiosPage />;
  const current = PREFERENCE_TABS.find((item) => item.id === tab);
  const Icon = TAB_ICONS[tab];
  return (
    <section aria-label="Preferences" className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border/50 pr-2 pl-4 max-[900px]:pl-2">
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
        {tab === "coordinator" && coordinator !== undefined ? (
          <Avatar
            avatar={coordinator.avatar}
            color={coordinator.color}
            className="size-5 max-[900px]:hidden"
          />
        ) : (
          <Icon className="size-4 shrink-0 text-muted-foreground max-[900px]:hidden" />
        )}
        <h1 className="truncate text-sm font-semibold max-[900px]:sr-only">
          {tab === "coordinator"
            ? (coordinator?.name ?? current?.title)
            : current?.title}
        </h1>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {settings.some((setting) =>
            preferences.isSet(setting.key as never),
          ) ? (
            <ControlButton
              label="Reset this page to defaults"
              onClick={() =>
                setConfirm({
                  title: `Reset ${current?.title ?? "this page"} to defaults?`,
                  description:
                    "Every setting on this page goes back to its default.",
                  confirm: "Reset",
                  run: async () => {
                    for (const setting of settings)
                      if (preferences.isSet(setting.key as never))
                        await preferences.set(setting.key as never, null);
                    return undefined;
                  },
                })
              }
            >
              <RotateCcwIcon />
            </ControlButton>
          ) : null}
          {current?.place === "client" ? (
            <Hint label={SCOPES.client.hint}>
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5">
                <MonitorIcon />
                {SCOPES.client.label}
              </span>
            </Hint>
          ) : null}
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
              label:
                item.id === "coordinator"
                  ? (coordinator?.name ?? item.title)
                  : item.title,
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
                  {item.id === "coordinator"
                    ? (coordinator?.name ?? item.title)
                    : item.title}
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
          <div className="px-6 py-4 max-[900px]:px-4">
            <PageWidth width={PAGE_WIDTH[tab]}>{body}</PageWidth>
          </div>
        </ScrollArea>
      )}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </section>
  );
}
