// When an agent starts by itself: its schedule, set, changed and taken away in place. An agent with one works for Athena, in
// a lasting conversation that opens from here. The Schedules page lists the same schedules.
import {
  type AgentState,
  onTeam,
  type Schedule,
  type Workspace,
} from "@workstation/protocol";
import { Button, ErrorLine, IconButton, SettingsRow } from "@workstation/ui";
import { MessageCircleIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { nextText, whenText } from "@/features/conversation/schedules/form.ts";
import { ScheduleDialog } from "@/features/conversation/schedules/ScheduleDialog.tsx";
import type { useSchedules } from "@/features/conversation/schedules/use-schedules.ts";
import { openConversation } from "@/state/window/tabs.ts";

/** Its lasting conversation, when it works for Athena, and the schedules that start it there. */
export function workOf(
  agent: Pick<AgentState, "name">,
  workspace: Workspace | undefined,
  schedules: readonly Schedule[] | undefined,
): { conversation: number | undefined; schedules: Schedule[] } {
  const conversation = workspace?.conversations.find(
    (item) =>
      item.archived !== true &&
      item.agent === agent.name &&
      onTeam(item, workspace.coordinator),
  )?.id;
  return {
    conversation,
    schedules:
      conversation === undefined
        ? []
        : (schedules ?? []).filter(
            ({ where }) =>
              where.kind === "conversation" &&
              where.conversationId === conversation,
          ),
  };
}

/** Whether it can have one: one that only helps on the side has no conversation of its own. */
export const canBeScheduled = (agent: AgentState): boolean =>
  agent.scope !== "builtin" &&
  agent.scope !== "project" &&
  agent.status === "ok" &&
  agent.enabled &&
  agent.mode !== "ask";

export function AgentSchedule({
  agent,
  workspace,
  store,
}: {
  agent: AgentState;
  workspace: Workspace | undefined;
  store: ReturnType<typeof useSchedules>;
}) {
  const [editing, setEditing] = useState<{ schedule?: Schedule }>();
  const [problem, setProblem] = useState<string>();
  const { conversation, schedules } = workOf(agent, workspace, store.schedules);
  const athena = workspace?.profile.name ?? "Athena";
  const talk =
    conversation === undefined ? null : (
      <IconButton
        label={`Open the conversation of ${agent.name}`}
        onClick={() => openConversation(conversation)}
      >
        <MessageCircleIcon />
      </IconButton>
    );
  const info = `Starts it by itself, with only the tools and services its file names. It remembers what it saw before, and tells ${athena} what it finds.`;
  return (
    <>
      {schedules.length > 0 ? (
        schedules.map((schedule) => (
          <SettingsRow
            key={schedule.id}
            label="Schedule"
            info={info}
            hint={`${whenText(schedule.when)} · ${nextText(schedule, Date.now())}`}
          >
            {talk}
            <IconButton
              label={`Change the schedule of ${agent.name}`}
              onClick={() => setEditing({ schedule })}
            >
              <PencilIcon />
            </IconButton>
            <IconButton
              danger
              label={`Remove the schedule of ${agent.name}`}
              onClick={() => void store.remove(schedule.id).then(setProblem)}
            >
              <Trash2Icon />
            </IconButton>
          </SettingsRow>
        ))
      ) : (
        <SettingsRow
          label="Schedule"
          info={info}
          hint={
            conversation === undefined
              ? "None: it works when it is called."
              : `None: it works when ${athena} hands it something.`
          }
        >
          {talk}
          <Button size="sm" variant="outline" onClick={() => setEditing({})}>
            Set a schedule
          </Button>
        </SettingsRow>
      )}
      <ErrorLine className="px-4">{problem}</ErrorLine>
      {editing === undefined ? null : (
        <ScheduleDialog
          open
          agent={agent.name}
          {...(editing.schedule === undefined
            ? {}
            : { schedule: editing.schedule })}
          workspace={workspace}
          onClose={() => setEditing(undefined)}
          onSave={async (input) => {
            const error =
              editing.schedule === undefined
                ? await store.startAgent(agent.name, input)
                : await store.update(editing.schedule.id, input);
            if (error === undefined) setEditing(undefined);
            return error;
          }}
        />
      )}
    </>
  );
}
