// Activity, one page: what is at work now and what was done, with what it cost in tokens, and beside it how full the
// plans and this computer are.
import type { Workspace } from "@workstation/protocol";
import { MachineFacts } from "@/components/MachineFacts.tsx";
import { Done } from "./Done.tsx";
import { Now } from "./Now.tsx";
import { Plans } from "./Plans.tsx";

export function ActivityPage({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  return (
    <div className="@container h-full overflow-y-auto">
      <h1 className="sr-only">Activity</h1>
      <div className="mx-auto grid max-w-[77.5rem] items-start gap-x-16 px-5 pt-1.5 pb-15 @min-[60rem]:grid-cols-[minmax(0,1fr)_18.5rem] @min-[60rem]:px-10">
        <div className="min-w-0">
          <Now workspace={workspace} onOpen={onOpen} />
          <Done workspace={workspace} onOpen={onOpen} />
        </div>
        <aside
          aria-label="Plans and this computer"
          className="flex min-w-0 flex-col gap-6 @max-[60rem]:mt-8 @min-[60rem]:sticky @min-[60rem]:top-0"
        >
          <Plans />
          <section aria-labelledby="activity-computer">
            <h2
              id="activity-computer"
              className="flex h-13 items-center text-[15px] font-medium"
            >
              This computer
            </h2>
            <div className="text-[13.5px]">
              <MachineFacts sortable />
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
