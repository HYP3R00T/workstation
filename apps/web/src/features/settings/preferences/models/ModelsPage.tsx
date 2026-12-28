// Preferences › Models & providers: what agents run on, and then only what fits that. On Claude Code its program, account
// and plan; on pi the accounts with the models the owner hand-picked, and what they may spend. For both, the models that
// do the small jobs around a conversation, the one that draws pictures, and the engines for sound and video.
import type { ClaudeCodeStatus, ProviderState } from "@workstation/protocol";
import { Section, SettingsGroup } from "@workstation/ui";
import { useState } from "react";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { NARROW } from "@/components/settings/layout.tsx";
import { ModelsPanel } from "@/features/agent/models/ModelsPanel.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useOnClaudeCode } from "@/state/settings/mode.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { ClaudeCodeSection } from "./ClaudeCodeSection.tsx";
import { ExtraModelsSection, ImageModelSection } from "./ExtraModels.tsx";
import { LearningModel } from "./LearningModel.tsx";
import { BackgroundModelRow, ModelRow } from "./model-rows.tsx";
import { RunsOn } from "./RunsOn.tsx";
import { SoundSection } from "./SoundSection.tsx";

export function ModelsPage({ state }: { state: ProviderState | undefined }) {
  const preferences = usePreferences();
  const onClaudeCode = useOnClaudeCode();
  const [asked, setAsked] = useState(0);
  const claude = useFetched<ClaudeCodeStatus>(
    asked === 0 ? "/api/claude-code" : `/api/claude-code?again=${asked}`,
    0,
    `${preferences.value("claudeCode.command")} ${preferences.value("claudeCode.account")}`,
  );
  return (
    <div className="flex flex-col gap-10 py-2">
      <div className={NARROW}>
        <RunsOn status={claude.value} />
      </div>
      {/* On pi only while it is not found: without its path it could not be switched to. */}
      {onClaudeCode || claude.value?.installed === false ? (
        <div className={NARROW}>
          <ClaudeCodeSection
            status={claude.value}
            failed={claude.failed}
            again={() => setAsked(Date.now())}
            reload={claude.reload}
          />
        </div>
      ) : null}
      {onClaudeCode ? null : (
        <Section
          title="Accounts and models"
          info="Sign in with a subscription or add an API key, then hand-pick the models you want and put them in order."
        >
          <div className="h-[38rem] min-h-0">
            <ModelsPanel state={state} />
          </div>
        </Section>
      )}
      <div className={`${NARROW} flex flex-col gap-10`}>
        {onClaudeCode ? null : (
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
        )}
        <Section
          title="Models for other work"
          info="Each conversation has a model of its own. These do the jobs around them."
        >
          <SettingsGroup>
            {onClaudeCode ? null : (
              <ModelRow
                setting="models.helpers"
                label="Helpers"
                none="Same as the agent"
                info="For agents that another agent starts. One that asks for a model by name still gets it."
                state={state}
              />
            )}
            <BackgroundModelRow state={state} />
            <ModelRow
              setting="models.summaries"
              label="Summaries"
              none="Same as the conversation"
              info={
                onClaudeCode
                  ? "For the ones you ask for with /compact. The automatic ones are Claude Code's own."
                  : "Shortens long conversations. If it fails, the conversation's own model does it."
              }
              state={state}
            />
            <LearningModel state={state} />
          </SettingsGroup>
        </Section>
        {onClaudeCode ? <ImageModelSection /> : <ExtraModelsSection />}
        <Section title="Requests" info="When a model does not answer.">
          <SettingsGroup>
            <DeclaredRows keys={["agent.retries", "usage.switchAt"]} />
          </SettingsGroup>
        </Section>
        <SoundSection />
      </div>
    </div>
  );
}
