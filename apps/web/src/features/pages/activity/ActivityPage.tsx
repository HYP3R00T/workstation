// Activity: what the agents do and did. What is under way is on top, each piece with Stop, by whether it waits on you or runs; under it, by day, every answer
// that ended (how it went, how long, what it spent), work moving to another subscription, and Workstation starting.
// Failed keeps only what went wrong: the failures Core handled without failing an answer, then the answers that failed.
// Record is every command and tool that ran, and what you agreed to, to search.
// What agents spent is Usage, its own space beside this one.

import type { Workspace } from "@workstation/protocol";
import { IconButton, PageHeader } from "@workstation/ui";
import { CircleStopIcon } from "lucide-react";
import { askToStopEverything } from "@/components/StopEverything.tsx";
import { useStudioJobs } from "@/features/apps/studios/runtime.ts";
import { atWork } from "@/features/conversation/tasks/task-text.ts";
import { TITLES, tabStore } from "./activity-tabs.ts";
import { Errors } from "./Errors.tsx";
import { RecordView } from "./RecordView.tsx";
import { Running } from "./Running.tsx";
import { Timeline } from "./Timeline.tsx";

export function ActivityPage({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const tab = tabStore.use();
  const jobs = useStudioJobs();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        trail={["Activity", TITLES[tab]]}
        actions={
          atWork(workspace?.tasks ?? []).length + jobs.length === 0 ? null : (
            <IconButton label="Stop everything" onClick={askToStopEverything}>
              <CircleStopIcon />
            </IconButton>
          )
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          {tab === "record" ? (
            <RecordView workspace={workspace} onOpen={onOpen} />
          ) : tab === "failed" ? (
            <Errors workspace={workspace} onOpen={onOpen} />
          ) : (
            <Running workspace={workspace} onOpen={onOpen} />
          )}
          {tab === "record" ? null : (
            <Timeline
              key={tab}
              workspace={workspace}
              failed={tab === "failed"}
              onOpen={onOpen}
            />
          )}
        </div>
      </div>
    </div>
  );
}
