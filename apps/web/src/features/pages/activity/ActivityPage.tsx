// Activity, one page: what is at work now and what was done, with what it cost in tokens, and beside it the plans with
// their accounts and this computer. A wide page has the computer on the left and the plans on the right, a narrower one
// both on the right, and a phone both under the work.
import type { Workspace } from "@workstation/protocol";
import { useNow } from "@/lib/use-now.ts";
import { ByAccount } from "./ByAccount.tsx";
import { Computer } from "./Computer.tsx";
import { Done } from "./Done.tsx";
import { filters } from "./filters.ts";
import { Now } from "./Now.tsx";
import { Plans } from "./Plans.tsx";
import { useThings } from "./things.tsx";
import { useDone } from "./use-work.ts";

export function ActivityPage({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const now = useNow(60_000);
  const { model } = filters.use();
  const done = useDone(workspace);
  const thingOf = useThings(
    workspace,
    [
      ...(done.page?.choices.model ?? []).map(({ key }) => key),
      ...(model === undefined ? [] : [model]),
    ],
    now,
  );
  return (
    <div className="@container/page h-full overflow-y-auto">
      <h1 className="sr-only">Activity</h1>
      <div className="mx-auto grid max-w-[105rem] items-start gap-x-14 px-5 pt-1.5 pb-15 @min-[56rem]/page:grid-cols-[minmax(0,1fr)_18rem] @min-[56rem]/page:grid-rows-[auto_1fr] @min-[56rem]/page:px-10 @min-[92rem]/page:grid-cols-[18rem_minmax(0,1fr)_18rem]">
        <div className="@container min-w-0 @min-[56rem]/page:row-span-2 @min-[92rem]/page:col-start-2 @min-[92rem]/page:row-start-1">
          <Now workspace={workspace} onOpen={onOpen} />
          <Done
            workspace={workspace}
            done={done}
            thingOf={thingOf}
            now={now}
            onOpen={onOpen}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-3 @max-[56rem]/page:mt-8 @min-[92rem]/page:col-start-3 @min-[92rem]/page:row-start-1">
          <Plans />
          <ByAccount done={done} thingOf={thingOf} />
        </div>
        <div className="min-w-0 @max-[56rem]/page:mt-4 @min-[56rem]/page:mt-3 @min-[92rem]/page:col-start-1 @min-[92rem]/page:row-start-1 @min-[92rem]/page:mt-0">
          <Computer />
        </div>
      </div>
    </div>
  );
}
