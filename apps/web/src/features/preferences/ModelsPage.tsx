// Preferences › Models & providers: the accounts and the models the owner hand-picked for their picker, in order
// (Providers); what a new conversation starts with, every choice a list of the picker's models (Defaults); and how
// Core talks to providers (Requests).
import type { BackgroundModel, ProviderState } from "@workstation/protocol";
import {
  BACKGROUND_OFF,
  settingDefinition,
} from "@workstation/protocol/settings";
import {
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";
import { ModelsPanel } from "@/features/models/ModelsPanel.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/preferences.tsx";

export function ModelsPage({ state }: { state: ProviderState | undefined }) {
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section
        title="Accounts and models"
        info="Sign in with a subscription or add an API key, then hand-pick the models you want and put them in order."
      >
        <div className="h-[38rem] min-h-0">
          <ModelsPanel state={state} />
        </div>
      </Section>
      <Section
        title="Defaults"
        info="What new conversations start with, and what does other work. Each list holds only the models in your picker."
      >
        <SettingsGroup>
          <ModelRow
            setting="models.defaultModel"
            label="Model"
            none="Same as last"
            info="Same as last: the model you used most recently."
            state={state}
          />
          <DefaultThinking />
          <ModelRow
            setting="models.helpers"
            label="Helpers"
            none="Same as the agent"
            info="For agents that another agent starts. One that asks for a model by name still gets it."
            state={state}
          />
          <ModelRow
            setting="models.summaries"
            label="Summaries"
            none="Same as the conversation"
            info="Shortens long conversations. If it fails, the conversation's own model does it."
            state={state}
          />
          <BackgroundModelRow state={state} />
        </SettingsGroup>
      </Section>
      <Section
        title="Spending"
        info="At a limit, work without you waits and the Inbox says so. Your own message always goes through, after a warning."
      >
        <SettingsGroup>
          <DeclaredRows
            keys={["spending.day", "spending.month", "spending.share"]}
          />
        </SettingsGroup>
      </Section>
      <Section title="Requests" info="How Core talks to providers.">
        <SettingsGroup>
          <DeclaredRows keys={["agent.retries", "usage.switchAt"]} />
        </SettingsGroup>
      </Section>
    </div>
  );
}

function ModelRow({
  setting,
  label,
  none,
  info,
  state,
}: {
  setting: "models.defaultModel" | "models.helpers" | "models.summaries";
  label: string;
  none: string;
  info: string;
  state: ProviderState | undefined;
}) {
  const preferences = usePreferences();
  return (
    <SettingsRow
      data-setting={setting}
      label={label}
      htmlFor={setting}
      info={info}
    >
      <ModelSelect
        id={setting}
        label={label}
        state={state}
        value={String(preferences.value(setting) ?? "")}
        none={none}
        onChange={(next) => void preferences.set(setting, next)}
      />
    </SettingsRow>
  );
}

function DefaultThinking() {
  const preferences = usePreferences();
  const setting = settingDefinition("models.defaultThinking");
  if (setting?.type !== "enum") return null;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor="default-thinking"
      info="How hard a new conversation's model thinks before answering. A model that cannot go that high uses its highest."
    >
      <SettingSelect
        id="default-thinking"
        label="Default thinking"
        value={String(preferences.value("models.defaultThinking"))}
        items={setting.options}
        onChange={(next) =>
          void preferences.set("models.defaultThinking", next)
        }
      />
    </SettingsRow>
  );
}

function BackgroundModelRow({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  const setting = settingDefinition("models.background");
  const picked = String(preferences.value("models.background") ?? "");
  const { value: found } = useFetched<BackgroundModel>(
    "/api/background-model",
    0,
    `${picked} ${state?.providers.map((item) => item.connected).join()} ${preferences.value("models.enabled")}`,
  );
  if (setting === undefined) return null;
  const using = found?.using;
  return (
    <SettingsRow
      data-setting={setting.key}
      label={setting.title}
      htmlFor="background-model"
      info={setting.description}
    >
      <ModelSelect
        id="background-model"
        label={setting.title}
        state={state}
        value={picked}
        none={
          picked !== "" || found === undefined
            ? "Automatic"
            : `Automatic (${using?.slice(using.indexOf("/") + 1) ?? "none yet"})`
        }
        off={BACKGROUND_OFF}
        onChange={(next) => void preferences.set("models.background", next)}
      />
    </SettingsRow>
  );
}
