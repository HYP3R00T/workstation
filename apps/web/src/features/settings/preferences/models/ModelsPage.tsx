// Preferences › Models & providers: the two places models come from, providers through pi and other programs on this
// computer, what may be spent, the models that do the small jobs around a conversation and draw pictures, and the engines
// for sound and video.
import type { ClaudeCodeStatus, ProviderState } from "@workstation/protocol";
import { Section, SettingsGroup } from "@workstation/ui";
import { useState } from "react";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { ModelsPanel } from "@/features/agent/models/ModelsPanel.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { ClaudeCodeSection } from "./ClaudeCodeSection.tsx";
import { DictationSection } from "./DictationSection.tsx";
import { ExtraModelsSection } from "./ExtraModels.tsx";
import { LearningModel } from "./LearningModel.tsx";
import { BackgroundModelRow, ModelRow } from "./model-rows.tsx";
import { SoundSection } from "./SoundSection.tsx";

export function ModelsPage({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  const [asked, setAsked] = useState(0);
  const claude = useFetched<ClaudeCodeStatus>(
    asked === 0 ? "/api/claude-code" : `/api/claude-code?again=${asked}`,
    0,
    `${preferences.value("claudeCode.command")} ${preferences.value("claudeCode.account")}`,
  );
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section
        title="Providers"
        info="Their models answer through pi, which comes with Workstation. Sign in with a subscription or add an API key, then hand-pick the models you want and put them in order."
      >
        <div className="h-[38rem] min-h-0">
          <ModelsPanel state={state} />
        </div>
      </Section>
      {/* A column as on a narrow page, but at the left, under the table. */}
      <div className="flex w-full max-w-3xl flex-col gap-10">
        <Section
          title="Other programs"
          info="Agent programs installed on this computer. Their models are in the same list: a conversation with one of them runs on that program."
        >
          <ClaudeCodeSection
            status={claude.value}
            failed={claude.failed}
            again={() => setAsked(Date.now())}
            reload={claude.reload}
          />
        </Section>
        <Section
          title="Spending"
          info="At a limit, work without you waits and the Inbox says so. Your own message always goes through, after a warning. The dollars are for what is paid per use, the share for subscriptions, a Claude plan too."
        >
          <SettingsGroup>
            <DeclaredRows
              keys={["spending.day", "spending.month", "spending.share"]}
            />
          </SettingsGroup>
        </Section>
        <Section
          title="Models for other work"
          info="Each conversation has a model of its own. These do the jobs around them."
        >
          <SettingsGroup>
            <ModelRow
              setting="models.helpers"
              label="Helpers"
              none="Same as the agent"
              info="For agents that another agent starts. One that asks for a model by name still gets it."
              state={state}
            />
            <BackgroundModelRow state={state} />
            <ModelRow
              setting="models.summaries"
              label="Summaries"
              none="Same as the conversation"
              info="Shortens long conversations. If it fails, the conversation's own model does it. Claude Code writes its automatic ones itself; this is then for /compact."
              state={state}
            />
            <LearningModel state={state} />
          </SettingsGroup>
        </Section>
        <ExtraModelsSection />
        <Section title="Requests" info="When a model does not answer.">
          <SettingsGroup>
            <DeclaredRows keys={["agent.retries", "usage.switchAt"]} />
          </SettingsGroup>
        </Section>
        <DictationSection />
        <SoundSection />
      </div>
    </div>
  );
}
