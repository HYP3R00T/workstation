// Preferences › Models & providers: the accounts and the models the owner hand-picked for their picker, in order
// (Providers); what a new conversation starts with, every choice a list of the picker's models (Defaults); and how
// Core talks to providers (Requests). Routing has no row here: coordinators decide where work goes.
import type { ProviderState } from "@workstation/protocol";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  ComingSoonRow,
  Section,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { ModelSelect } from "@/features/models/ModelSelect.tsx";
import { ModelsPanel } from "@/features/models/ModelsPanel.tsx";
import { DeclaredRows } from "./rows.tsx";
import { usePreferences } from "./use-preferences.tsx";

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
        info="What a new conversation starts with. Each list holds only the models in your picker."
      >
        <SettingsGroup>
          <DefaultModel state={state} />
          <DefaultThinking />
          <TitleModel state={state} />
        </SettingsGroup>
      </Section>
      <Section
        title="Workers"
        info="Which model a coordinator's worker runs on, learned from how its kind of work went."
      >
        <SettingsGroup>
          <DeclaredRows keys={["models.ladder"]} />
          <ComingSoonRow
            label="Switch provider near its limit"
            info="Moves workers to another signed-in provider when one is close to its plan limit, keeping a reserve for the coordinator. Waits on reading each plan's limits."
          />
        </SettingsGroup>
      </Section>
      <Section title="Requests" info="How Core talks to providers.">
        <SettingsGroup>
          <DeclaredRows keys={["agent.retries"]} />
          <ComingSoonRow
            label="Prompt cache length"
            info="For API-key providers: keep the cache 5 minutes or 1 hour. Subscriptions decide this themselves."
            preview={
              <SettingSelect
                label="Prompt cache length"
                value="short"
                items={[
                  { value: "short", label: "5 minutes" },
                  { value: "long", label: "1 hour" },
                  { value: "off", label: "Off" },
                ]}
                onChange={() => undefined}
              />
            }
          />
        </SettingsGroup>
      </Section>
    </div>
  );
}

function DefaultModel({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  return (
    <SettingsRow
      data-setting="models.defaultModel"
      label="Model"
      htmlFor="default-model"
      info="Same as last: the model you used most recently."
    >
      <ModelSelect
        id="default-model"
        label="Default model"
        state={state}
        value={String(preferences.value("models.defaultModel") ?? "")}
        none="Same as last"
        onChange={(next) => void preferences.set("models.defaultModel", next)}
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

function TitleModel({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  return (
    <SettingsRow
      data-setting="chat.titleModel"
      label="Conversation titles"
      htmlFor="title-model"
      info="A model is asked once, after the first message, for a short title."
    >
      <ModelSelect
        id="title-model"
        label="Conversation titles"
        state={state}
        value={String(preferences.value("chat.titleModel") ?? "")}
        none="From your first message"
        onChange={(next) => void preferences.set("chat.titleModel", next)}
      />
    </SettingsRow>
  );
}
