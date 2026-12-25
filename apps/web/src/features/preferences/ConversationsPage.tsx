// Preferences › Conversations: how long an answer may go on and what happens to messages sent meanwhile (Answers),
// how much of the model's window a conversation uses and when older messages become a summary (Context), what Core
// notices for the agents (Habits), what is learned from the work and by which model (Learning), how conversations are
// searched (Search), whether file changes can be undone (Files), and how archived conversations go (Archive), with the
// archived ones listed to restore or delete.

import type {
  ConversationInfo,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import {
  CLAUDE_USUAL_CONTEXT,
  settingDefinition,
} from "@workstation/protocol/settings";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  IconButton,
  Section,
  SettingsGroup,
} from "@workstation/ui";
import {
  ArchiveRestoreIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import {
  ConfirmDialog,
  type ConfirmSpec,
  deleteSpec,
} from "@/components/dialogs.tsx";
import {
  DeclaredRows,
  Fact,
  SliderSetting,
} from "@/components/settings/DeclaredRows.tsx";
import { SettingRow } from "@/components/settings/SettingRow.tsx";
import { MeaningRow } from "@/features/memory/MeaningRow.tsx";
import { useOnClaudeCode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { workspaceApi } from "@/state/workspace.ts";
import { LearningModel } from "./LearningModel.tsx";

const DAY = 24 * 60 * 60 * 1000;

export function ConversationsPage({
  state,
  workspace,
}: {
  state: ProviderState | undefined;
  workspace: Workspace | undefined;
}) {
  const onClaudeCode = useOnClaudeCode();
  const archiveDays = settingDefinition("conversations.archiveDays");
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section
        title="Answers"
        info="How long an agent may keep going, and what happens to messages you send while it works."
      >
        <SettingsGroup>
          <DeclaredRows
            keys={[
              "agent.maxTurns",
              "queue.steering",
              "queue.followUp",
              "queue.afterFailedRun",
            ]}
          />
        </SettingsGroup>
      </Section>
      {onClaudeCode ? null : (
        <Section
          title="Workers"
          info="Agents that other agents start. One that has to wait shows as Waiting its turn."
        >
          <SettingsGroup>
            <DeclaredRows
              keys={[
                "agent.workersAtOnce",
                "agent.taskMinutes",
                "agent.taskTokens",
              ]}
            />
          </SettingsGroup>
        </Section>
      )}
      <Section
        title="Context"
        info="How much of the model's window a conversation uses, and when older messages become a summary."
      >
        <SettingsGroup>
          <SliderSetting
            settingKey="context.limit"
            recommended={["200000"]}
            ticks={["32000", "200000", "1000000"]}
            format={(label) =>
              label === "Whole window"
                ? "The model's whole window"
                : `${label} tokens`
            }
          />
          <SliderSetting
            settingKey="claudeCode.contextLimit"
            usual={{
              value: "default",
              label: "Claude's default",
              at: CLAUDE_USUAL_CONTEXT,
            }}
            ticks={["100000", CLAUDE_USUAL_CONTEXT, "1000000"]}
            format={(label) => `${label} tokens`}
          />
          <SliderSetting
            settingKey="context.summarizeAt"
            recommended={["80", "85", "90"]}
            recommendedText="Recommended: 80–90%"
            ticks={["50", "80", "90", "95"]}
          />
          <DeclaredRows
            keys={[
              "agent.autoCompaction",
              "agent.compactionBackground",
              "agent.compactionKeepRecent",
            ]}
          />
        </SettingsGroup>
      </Section>
      <Section
        title="Habits"
        info="Core notices these itself. An ordinary answer costs no extra model call."
      >
        <SettingsGroup>
          <DeclaredRows keys={["habits.promises", "habits.failures"]} />
        </SettingsGroup>
      </Section>
      <Section
        title="Learning"
        info="What is learned becomes a note, or waits for you in the Inbox. Ask Athena what she knows, or to review past work now."
      >
        <SettingsGroup>
          <DeclaredRows
            keys={[
              "coordinator.learning",
              "habits.corrections",
              "learning.offers",
              "learning.review",
            ]}
          />
          <LearningModel state={state} />
        </SettingsGroup>
      </Section>
      <Section title="Search">
        <SettingsGroup>
          <MeaningRow />
        </SettingsGroup>
      </Section>
      <Section title="Files">
        <SettingsGroup>
          <DeclaredRows keys={["agents.wholeHome", "undo.keep"]} />
        </SettingsGroup>
      </Section>
      <Section
        title="Archive"
        info="Nothing is archived on its own. Archive or delete from any conversation list, or ask Athena to clean up."
      >
        <SettingsGroup>
          {archiveDays === undefined ? null : (
            <SettingRow setting={archiveDays} />
          )}
          <Archived workspace={workspace} />
        </SettingsGroup>
      </Section>
    </div>
  );
}

/** How many are archived and when the next goes, opening to the list of them, each to restore or delete. */
function Archived({ workspace }: { workspace: Workspace | undefined }) {
  const preferences = usePreferences();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const days = Number(preferences.value("conversations.archiveDays")) || 0;
  const archived = (workspace?.conversations ?? [])
    .filter((item) => item.archived === true)
    .sort((a, b) => (a.archivedAt ?? 0) - (b.archivedAt ?? 0));
  const now = Date.now();
  const leftOf = (item: ConversationInfo) =>
    days === 0 || item.archivedAt === undefined
      ? undefined
      : Math.max(0, Math.ceil((item.archivedAt + days * DAY - now) / DAY));
  const first = archived[0];
  const soonest = first === undefined ? undefined : leftOf(first);
  const summary =
    archived.length === 0
      ? "None archived."
      : `${archived.length} archived${
          soonest === undefined
            ? ""
            : soonest === 0
              ? ", the oldest goes today"
              : `, the oldest goes in ${soonest} day${soonest === 1 ? "" : "s"}`
        }.`;
  const projectOf = (item: ConversationInfo) => {
    const section = workspace?.sections.find((s) => s.id === item.sectionId);
    return workspace?.projects.find((p) => p.id === section?.projectId)?.name;
  };
  return (
    <>
      <Fact
        title="Archived conversations"
        action={
          archived.length === 0 ? undefined : (
            <IconButton
              label={open ? "Hide archived" : "Show archived"}
              onClick={() => setOpen(!open)}
            >
              {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
            </IconButton>
          )
        }
      >
        {summary}
      </Fact>
      {open ? (
        archived.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Nothing archived</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul aria-label="Archived conversations" className="px-2 pb-2">
            {archived.map((item) => {
              const left = leftOf(item);
              return (
                <li
                  key={item.id}
                  className="flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted/60"
                >
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {item.title}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {projectOf(item) ?? "No project"}
                    {left === undefined ? "" : ` · goes in ${left} d`}
                  </span>
                  <IconButton
                    label="Restore"
                    onClick={() =>
                      void workspaceApi.updateConversation(item.id, {
                        archived: false,
                      })
                    }
                  >
                    <ArchiveRestoreIcon />
                  </IconButton>
                  <IconButton
                    danger
                    label="Delete"
                    onClick={() => setConfirm(deleteSpec(item))}
                  >
                    <Trash2Icon />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        )
      ) : null}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </>
  );
}
