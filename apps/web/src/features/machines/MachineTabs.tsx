// The machines a machine page of Preferences can edit, as a small switch in the page header, each with its connection.
// Only the Core that served this page exists for now; others join when the browser can reach more machines.

import { Hint, StatusDot, Tabs, TabsList, TabsTrigger } from "@workstation/ui";
import { STATUS } from "@/components/status.ts";
import type { Status } from "@/features/chat/conversation-state.ts";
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
      <Hint
        label={`${only.name}: ${STATUS[onlyStatus].label}`}
        render={
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" />
        }
      >
        <StatusDot
          tone={STATUS[onlyStatus].tone}
          pulse={STATUS[onlyStatus].pulse === true}
        />
        <span className="truncate">{only.name}</span>
      </Hint>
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
            <Hint
              key={item.id}
              label={`${item.name}: ${STATUS[itemStatus].label}`}
              render={
                <TabsTrigger
                  value={item.id}
                  className="max-w-40 px-2 text-xs"
                />
              }
            >
              <StatusDot
                tone={STATUS[itemStatus].tone}
                pulse={STATUS[itemStatus].pulse === true}
              />
              <span className="truncate">{item.name}</span>
            </Hint>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
