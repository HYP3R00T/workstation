import { cn } from "cn";
// The machines a machine page of Preferences can edit, as a small switch in the page header, each with its connection.
// Only the Core that served this page exists for now; others join when the browser can reach more machines.

import { Tabs, TabsList, TabsTrigger } from "@workstation/ui";
import { STATUS } from "@/components/status.ts";
import type { Status } from "@/features/chat/use-conversation.ts";
import { knownMachines, type Machine } from "./machines.ts";

export function MachineTabs({
  machine,
  onMachine,
  status,
}: {
  machine: Machine;
  onMachine: (machine: Machine) => void;
  /** The connection to the machine that served this page. */
  status: Status;
}) {
  const machines = knownMachines();
  // With one machine there is nothing to choose: name it quietly, as "This browser" is named on client pages.
  const only = machines.length === 1 ? machines[0] : undefined;
  if (only !== undefined) {
    const onlyStatus: Status = only.kind === "local" ? status : "offline";
    return (
      <span
        title={`${only.name}: ${STATUS[onlyStatus].label}`}
        className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
      >
        <span
          aria-hidden="true"
          className={cn("size-2 shrink-0 rounded-full", STATUS[onlyStatus].dot)}
        />
        <span className="truncate">{only.name}</span>
      </span>
    );
  }
  return (
    <Tabs
      value={machine.id}
      onValueChange={(id) => {
        const next = machines.find((item) => item.id === id);
        if (next !== undefined) onMachine(next);
      }}
    >
      <TabsList aria-label="Machine to edit" className="h-7">
        {machines.map((item) => {
          const itemStatus: Status = item.kind === "local" ? status : "offline";
          return (
            <TabsTrigger
              key={item.id}
              value={item.id}
              title={`${item.name}: ${STATUS[itemStatus].label}`}
              className="max-w-40 px-2 text-xs"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  STATUS[itemStatus].dot,
                )}
              />
              <span className="truncate">{item.name}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
