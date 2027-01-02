// The pop-up of the machine's load, under the computer's name.
import { MachineFacts } from "@/components/MachineFacts.tsx";
import { useMachine } from "@/state/core/machine.ts";
import { PopupHeader } from "./Readout.tsx";

export function MachinePopup() {
  const hostname = useMachine((machine) => machine.hostname);
  return hostname === undefined ? null : (
    <div className="flex flex-col gap-3">
      <PopupHeader title={hostname} aside="Last 5 minutes" />
      <MachineFacts />
    </div>
  );
}
