// The Preferences page, shown in the main area; its categories are in the secondary sidebar (PreferencesNav). Every page
// is made of the shared settings parts. The Reset button resets the declared settings the page draws.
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
} from "@workstation/protocol/settings";
import { ErrorLine, IconButton, ScrollArea } from "@workstation/ui";
import { RotateCcwIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { PAGE_WIDTH, PageWidth } from "@/components/settings/layout.tsx";
import { AppearanceTab } from "@/features/settings/appearance/AppearanceTab.tsx";
import { CoordinatorPreferences } from "@/features/settings/coordinator/CoordinatorPreferences.tsx";
import { AgentsPage } from "@/features/settings/preferences/agents/AgentsPage.tsx";
import { BehaviourPage } from "@/features/settings/preferences/behaviour/BehaviourPage.tsx";
import { ConnectPage } from "@/features/settings/preferences/connect/ConnectPage.tsx";
import { ConversationsPage } from "@/features/settings/preferences/conversations/ConversationsPage.tsx";
import { HooksPage } from "@/features/settings/preferences/hooks/HooksPage.tsx";
import { KeyboardTab } from "@/features/settings/preferences/keyboard/KeyboardTab.tsx";
import { ModelsPage } from "@/features/settings/preferences/models/ModelsPage.tsx";
import { SkillsPage } from "@/features/settings/preferences/skills/SkillsPage.tsx";
import { StudiosPage } from "@/features/settings/preferences/studios/StudiosPage.tsx";
import { AboutPage } from "@/features/settings/preferences/system/AboutPage.tsx";
import { SystemPage } from "@/features/settings/preferences/system/SystemPage.tsx";
import { McpPage } from "@/features/settings/preferences/tools/McpPage.tsx";
import { PluginsPage } from "@/features/settings/preferences/tools/PluginsPage.tsx";
import { SecretsPage } from "@/features/settings/preferences/tools/SecretsPage.tsx";
import { ToolsPage } from "@/features/settings/preferences/tools/ToolsPage.tsx";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { countsHere, useClaudeHere } from "@/state/settings/programs.ts";
import { Crumbs, crumbsOf } from "./Crumbs.tsx";

export function PreferencesPage({
  tab,
  onTab,
  providers,
  coordinator,
  workspace,
}: {
  tab: PreferenceTab;
  onTab: (tab: PreferenceTab) => void;
  providers: ProviderState | undefined;
  coordinator: CoordinatorProfile | undefined;
  workspace?: Workspace | undefined;
}) {
  const preferences = usePreferences();
  const claudeHere = useClaudeHere();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const settings = (SETTINGS as readonly SettingDefinition[]).filter(
    (setting) =>
      setting.tab === tab &&
      setting.custom !== true &&
      countsHere(setting, claudeHere),
  );
  const body = pageFor(tab, { onTab, providers, coordinator, workspace });
  const current = PREFERENCE_TABS.find((item) => item.id === tab);
  return (
    <section aria-label="Preferences" className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-4">
        <Crumbs items={crumbsOf(tab, coordinator?.name)} />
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
        </div>
      </div>
      {preferences.error !== undefined && tab !== "keyboard" ? (
        <ErrorLine className="px-6 pt-3">{preferences.error}</ErrorLine>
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

/** Each tab's page. */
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
      return <AppearanceTab workspace={workspace} />;
    case "behaviour":
      return <BehaviourPage />;
    case "keyboard":
      return <KeyboardTab />;
    case "system":
      return <SystemPage nickname={workspace?.personalization?.nickname} />;
    case "connect":
      return <ConnectPage />;
    case "providers":
      return <ModelsPage state={providers} />;
    case "conversations":
      return <ConversationsPage state={providers} workspace={workspace} />;
    case "plugins":
      return <PluginsPage />;
    case "skills":
      return <SkillsPage />;
    case "agentdefs":
      return (
        <AgentsPage state={providers} workspace={workspace} onTab={onTab} />
      );
    case "mcp":
      return <McpPage />;
    case "hooks":
      return <HooksPage />;
    case "tools":
      return <ToolsPage />;
    case "secrets":
      return <SecretsPage workspace={workspace} />;
    case "coordinator":
      return (
        <CoordinatorPreferences
          profile={coordinator}
          workspace={workspace}
          onTab={onTab}
        />
      );
    case "studios":
      return <StudiosPage />;
    case "about":
      return <AboutPage />;
  }
}
