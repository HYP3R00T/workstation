// The Preferences page, shown in the main area; its categories are in the secondary sidebar (PreferencesNav), in three
// groups: This browser, Agents and Machine. Most tabs have a page of their own made of the shared settings parts; a
// tab without one lists the settings declared for it. The Reset button resets the declared settings the page draws.
import type {
  CoordinatorProfile,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import {
  PREFERENCE_TABS,
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
  SUB_PAGES,
} from "@workstation/protocol/settings";
import {
  Hint,
  IconButton,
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
import { AppearanceTab } from "@/features/appearance/AppearanceTab.tsx";
import type { Status } from "@/features/chat/use-conversation.ts";
import {
  ConfirmDialog,
  type ConfirmSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { CoordinatorPreferences } from "@/features/coordinator/CoordinatorPreferences.tsx";
import { MachineTabs } from "@/features/machines/MachineTabs.tsx";
import { usePreferenceMachine } from "@/features/machines/preference-machine.ts";
import { PersonalizationPage } from "@/features/personalization/PersonalizationPage.tsx";
import { AboutPage } from "./AboutPage.tsx";
import { AgentsPage } from "./AgentsPage.tsx";
import { ApplicationPage } from "./ApplicationPage.tsx";
import { ConversationsPage } from "./ConversationsPage.tsx";
import { GeneralPage } from "./GeneralPage.tsx";
import { InstructionsPage } from "./InstructionsPage.tsx";
import { KeyboardTab } from "./KeyboardTab.tsx";
import { PAGE_WIDTH, PageWidth } from "./layout.tsx";
import { ModelsPage } from "./ModelsPage.tsx";
import { NAV_TITLES } from "./PreferencesNav.tsx";
import { DeclaredRows } from "./rows.tsx";
import { SecretsPage } from "./SecretsPage.tsx";
import { SkillsPage } from "./SkillsPage.tsx";
import { StudiosPage } from "./StudiosPage.tsx";
import { ToolsPage } from "./ToolsPage.tsx";
import { usePreferences } from "./use-preferences.tsx";

export function PreferencesPage({
  tab,
  onTab,
  onClose,
  providers,
  status,
  coordinator,
  workspace,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  onClose: () => void;
  providers: ProviderState | undefined;
  status: Status;
  coordinator: CoordinatorProfile | undefined;
  workspace?: Workspace | undefined;
}) {
  const preferences = usePreferences();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const [machine, setMachine] = usePreferenceMachine();
  const settings = (SETTINGS as readonly SettingDefinition[]).filter(
    (setting) => setting.tab === tab && setting.custom !== true,
  );
  const body = pageFor(tab, { onTab, providers, coordinator, workspace });
  const current = PREFERENCE_TABS.find((item) => item.id === tab);
  // A sub-page, such as About, names the page it opens from, which leads back.
  const parent = SUB_PAGES[tab];
  const listed = PREFERENCE_TABS.filter(
    (item) => SUB_PAGES[item.id] === undefined || item.id === tab,
  );
  return (
    <section aria-label="Preferences" className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4 max-[900px]:pl-2">
        {/* On a narrow window the categories are in a drawer, so the way out sits here. */}
        <IconButton
          label="Close preferences"
          className="min-[901px]:hidden"
          onClick={onClose}
        >
          <ArrowLeftIcon />
        </IconButton>
        {/* On a narrow window the category menu on the right names the page. */}
        <span className="text-sm text-muted-foreground max-[900px]:hidden">
          Preferences
        </span>
        <span className="text-sm text-muted-foreground/60 max-[900px]:hidden">
          /
        </span>
        {parent === undefined ? null : (
          <>
            <button
              type="button"
              onClick={() => onTab(parent)}
              className="text-sm text-muted-foreground hover:text-foreground max-[900px]:hidden"
            >
              {NAV_TITLES[parent]?.title}
            </button>
            <span className="text-sm text-muted-foreground/60 max-[900px]:hidden">
              /
            </span>
          </>
        )}
        <h1 className="truncate text-sm font-medium max-[900px]:sr-only">
          {tab === "coordinator"
            ? (coordinator?.name ?? current?.title)
            : (NAV_TITLES[tab]?.title ?? current?.title)}
        </h1>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {settings.some((setting) =>
            preferences.isSet(setting.key as never),
          ) ? (
            <IconButton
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
            </IconButton>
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
            items={listed.map((item) => ({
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
              {listed.map((item) => (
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
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-6 py-4 max-[900px]:px-4">
          <PageWidth width={PAGE_WIDTH[tab]}>{body}</PageWidth>
        </div>
      </ScrollArea>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </section>
  );
}

/** Each tab's page; a tab without its own draws the settings declared for it. */
function pageFor(
  tab: PreferenceTab,
  {
    onTab,
    providers,
    coordinator,
    workspace,
  }: {
    onTab: (tab: PreferenceTab) => void;
    providers: ProviderState | undefined;
    coordinator: CoordinatorProfile | undefined;
    workspace: Workspace | undefined;
  },
): ReactNode {
  switch (tab) {
    case "appearance":
      return (
        <AppearanceTab
          workspace={workspace}
          onPersonalization={() => onTab("personalization")}
        />
      );
    case "application":
      return <ApplicationPage onTab={onTab} />;
    case "keyboard":
      return <KeyboardTab />;
    case "personalization":
      return <PersonalizationPage workspace={workspace} />;
    case "coordinator":
      return (
        <CoordinatorPreferences
          profile={coordinator}
          workspace={workspace}
          onTab={onTab}
        />
      );
    case "providers":
      return <ModelsPage state={providers} />;
    case "agentdefs":
      return <AgentsPage state={providers} onTab={onTab} />;
    case "instructions":
      return <InstructionsPage onTab={onTab} />;
    case "skills":
      return <SkillsPage />;
    case "tools":
      return <ToolsPage />;
    case "conversations":
      return <ConversationsPage onTab={onTab} workspace={workspace} />;
    case "advanced":
      return <GeneralPage />;
    case "secrets":
      return <SecretsPage workspace={workspace} />;
    case "studios":
      return <StudiosPage />;
    case "about":
      return <AboutPage />;
    default:
      return (
        <SettingsGroup>
          <DeclaredRows tab={tab} />
        </SettingsGroup>
      );
  }
}
