// The cards of figures: usage and this machine.

import { cn, Hint, StatusDot } from "@workstation/ui";
import { ActivityIcon, CpuIcon } from "lucide-react";
import { useShell } from "@/app/shell-context.ts";
import {
  gigabytes,
  useMachine,
  useUsageTotal,
} from "@/features/machines/use-machine.ts";
import { Card, Quiet } from "./card.tsx";

export const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function UsageCard() {
  const shell = useShell();
  const usage = useUsageTotal();
  const total = usage?.total;
  return (
    <Card icon={<ActivityIcon />} title="Usage">
      {total === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : total.totalTokens === 0 ? (
        <Quiet>Nothing spent yet.</Quiet>
      ) : (
        <button
          type="button"
          onClick={() => shell.selectActivity("usage")}
          className="flex flex-col items-start gap-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-2xl font-semibold tabular-nums">
            {compact.format(total.totalTokens)}
          </span>
          <span className="text-xs text-muted-foreground">
            tokens on this machine
            {total.cost > 0
              ? ` · $${total.cost.toFixed(2)} at list prices`
              : ""}
          </span>
        </button>
      )}
    </Card>
  );
}

export function Machine() {
  const machine = useMachine();
  return (
    <Card icon={<CpuIcon />} title="This computer">
      {machine === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : (
        <>
          <div className="flex flex-col gap-0.5">
            <p className="flex items-center gap-2 text-sm font-medium">
              <StatusDot tone="success" />
              {machine.hostname}
            </p>
            <p className="pl-6 text-xs text-muted-foreground">
              {machine.cores === undefined
                ? ""
                : `${machine.cores} ${machine.cores === 1 ? "core" : "cores"} · `}
              {Math.round(machine.memoryTotal / 1024 ** 3)} GB memory
              {machine.diskTotal === undefined
                ? ""
                : ` · ${Math.round(machine.diskTotal / 1024 ** 3)} GB disk`}
            </p>
          </div>
          <div className="mt-auto grid grid-cols-3 gap-4 text-xs text-muted-foreground">
            <Meter label="CPU" value={machine.cpu / 100} />
            <Meter
              label="Memory"
              value={machine.memoryUsed / Math.max(1, machine.memoryTotal)}
              hint={`${gigabytes(machine.memoryUsed)} of ${gigabytes(machine.memoryTotal)}`}
            />
            {machine.diskTotal === undefined ||
            machine.diskUsed === undefined ? null : (
              <Meter
                label="Disk"
                value={machine.diskUsed / Math.max(1, machine.diskTotal)}
                hint={`${gigabytes(machine.diskUsed)} of ${gigabytes(machine.diskTotal)}`}
              />
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function Meter({
  label,
  value,
  hint,
}: {
  label: string;
  value: number;
  hint?: string;
}) {
  const percent = Math.round(Math.min(1, value) * 100);
  return (
    <Hint label={hint} render={<div className="flex flex-col gap-1.5" />}>
      <span className="flex justify-between gap-2">
        <span>{label}</span>
        <span className="tabular-nums">{percent}%</span>
      </span>
      <span className="h-1 overflow-hidden rounded-full bg-foreground/10">
        <span
          className={cn(
            "block h-full rounded-full",
            value >= 0.85 ? "bg-warning" : "bg-foreground/50",
          )}
          style={{ width: `${percent}%` }}
        />
      </span>
    </Hint>
  );
}
