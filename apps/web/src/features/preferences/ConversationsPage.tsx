// Preferences › Conversations: how long an answer may go on and what happens to messages sent meanwhile (Answers),
// how much of the model's window a conversation uses and when older messages become a summary (Context), and how
// archived conversations go (Archive), with the archived ones listed to restore or delete.

import type { ConversationInfo, Workspace } from "@workstation/protocol";
import type { PreferenceTab } from "@workstation/protocol/settings";
import { settingDefinition } from "@workstation/protocol/settings";
import {
  ControlButton,
  EmptyState,
  SettingsGroup,
  SettingsSection,
} from "@workstation/ui";
import {
  ArchiveRestoreIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import {
  ConfirmDialog,
  type ConfirmSpec,
  deleteSpec,
} from "@/features/conversations/WorkspaceDialogs.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { DeclaredRows, Fact, SliderSetting } from "./rows.tsx";
import { SettingRow } from "./SettingRow.tsx";
import { usePreferences } from "./use-preferences.tsx";

const DAY = 24 * 60 * 60 * 1000;

export function ConversationsPage({
  onTab,
  workspace,
}: {
  onTab: (tab: PreferenceTab) => void;
  workspace: Workspace | undefined;
}) {
  const archiveDays = settingDefinition("conversations.archiveDays");
  return (
    <div className="flex flex-col gap-10 py-2">
      <SettingsSection
        title="Answers"
        line="How long an agent may keep going, and what happens to messages you send while it works."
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
      </SettingsSection>
      <SettingsSection
        title="Context"
        line="How much of the model's window a conversation uses, and when older messages become a summary."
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
          <Fact
            title="Summary instructions"
            action={
              <ControlButton
                label="Edit in Instructions"
                onClick={() => onTab("instructions")}
              >
                <PencilIcon />
              </ControlButton>
            }
          >
            Used by /compact. Automatic summaries use Durable's own prompt,
            which cannot be changed.
          </Fact>
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection
        title="Archive"
        line="Nothing is archived on its own. Archive or delete from any conversation list, or ask Athena to clean up."
      >
        <SettingsGroup>
          {archiveDays === undefined ? null : (
            <SettingRow setting={archiveDays} />
          )}
          <Archived workspace={workspace} />
        </SettingsGroup>
      </SettingsSection>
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
            <ControlButton
              label={open ? "Hide archived" : "Show archived"}
              onClick={() => setOpen(!open)}
            >
              {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
            </ControlButton>
          )
        }
      >
        {summary}
      </Fact>
      {open ? (
        archived.length === 0 ? (
          <EmptyState title="Nothing archived" />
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
                  <ControlButton
                    label="Restore"
                    size="icon-sm"
                    onClick={() =>
                      void workspaceApi.updateConversation(item.id, {
                        archived: false,
                      })
                    }
                  >
                    <ArchiveRestoreIcon />
                  </ControlButton>
                  <ControlButton
                    label="Delete"
                    size="icon-sm"
                    onClick={() => setConfirm(deleteSpec(item))}
                  >
                    <Trash2Icon />
                  </ControlButton>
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
