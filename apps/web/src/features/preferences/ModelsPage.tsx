// Preferences › Models & providers: the accounts and the models the owner hand-picked for their picker, in order
// (Providers); what a new conversation starts with, every choice a list of the picker's models (Defaults); and how
// Core talks to providers (Requests).
import type { ProviderState } from "@workstation/protocol";
import { Section, SettingsGroup } from "@workstation/ui";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { ModelsPanel } from "@/features/models/ModelsPanel.tsx";
import {
  BackgroundModelRow,
  DefaultThinking,
  ModelRow,
} from "./model-rows.tsx";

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
