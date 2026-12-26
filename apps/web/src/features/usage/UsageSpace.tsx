// Usage, its own space beside Activity: how much of each subscription is used, and what this machine's agents have spent
// (UsagePage). For deciding what to change, such as a cheaper model for a role, not for spending less at any cost.
import { PageHeader } from "@workstation/ui";
import { PaidKeys } from "./PaidKeys.tsx";
import { Subscriptions } from "./Subscriptions.tsx";
import { UsagePage } from "./UsagePage.tsx";

export function UsageSpace({ onOpen }: { onOpen: (id: number) => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader trail={["Usage"]} />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
          <Subscriptions />
          <PaidKeys />
          <UsagePage onOpen={onOpen} />
        </div>
      </div>
    </div>
  );
}
