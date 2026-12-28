// The pop-up of the machine's load: CPU and memory over the last five minutes, the disk, and what uses the most.
// Core lists programs only while this is open.
import type {
  LoadSample,
  MachineDetail,
  MachineLoad,
  ProgramLoad,
} from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { type ReactNode, useState } from "react";
import { ThinBar } from "@/components/ThinBar.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { CPU_BUSY, gigabytes, memoryText } from "@/state/core/machine.ts";
import { along, linePath, nearest } from "./load-graph.ts";
import { PopupHeader } from "./Readout.tsx";

const WIDTH = 296;
const HEIGHT = 44;

export function MachinePopup({ machine }: { machine: MachineLoad }) {
  const detail = useFetched<MachineDetail>("/api/machine/detail", 5000).value;
  const history = detail?.history ?? [];
  const { diskUsed, diskTotal } = machine;
  return (
    <div className="flex flex-col gap-3">
      <PopupHeader title={machine.hostname} aside="Last 5 minutes" />
      <Graph
        label="CPU"
        now={`${machine.cpu}%`}
        samples={history}
        value={(sample) => sample.cpu}
        max={100}
        text={(value) => `${value}%`}
        warn={machine.cpu >= CPU_BUSY}
      />
      <Graph
        label="Memory"
        now={memoryText(machine.memoryUsed, machine.memoryTotal)}
        samples={history}
        value={(sample) => sample.memory}
        max={machine.memoryTotal}
        text={(value) => gigabytes(value)}
      />
      {detail?.work === undefined ? null : (
        <div className="flex flex-col gap-1.5">
          <Line label="Agents and studios" warn={detail.work.short}>
            {detail.work.most === undefined
              ? gigabytes(detail.work.used)
              : memoryText(detail.work.used, detail.work.most)}
          </Line>
          {detail.work.most === undefined ? null : (
            <ThinBar share={detail.work.used / detail.work.most} />
          )}
          {detail.work.short ? (
            <span className="text-muted-foreground">
              New background work waits until some is free.
            </span>
          ) : null}
        </div>
      )}
      {diskUsed === undefined || diskTotal === undefined ? null : (
        <div className="flex flex-col gap-1.5">
          <Line label="Disk">
            {Math.round((diskUsed / diskTotal) * 100)}% full
          </Line>
          <ThinBar share={diskUsed / diskTotal} />
        </div>
      )}
      {detail?.programs === undefined ? null : (
        <Programs
          list={[
            ...detail.programs.top,
            ...detail.programs.studios,
            detail.programs.rest,
          ]}
        />
      )}
    </div>
  );
}

function Line({
  label,
  warn = false,
  children,
}: {
  label: string;
  warn?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", warn && "text-warning")}>
        {children}
      </span>
    </div>
  );
}

/** A line over the last five minutes; the pointer on it shows one moment's value in place of the present one. */
function Graph({
  label,
  now: current,
  samples,
  value,
  max,
  text,
  warn = false,
}: {
  label: string;
  now: string;
  samples: readonly LoadSample[];
  value: (sample: LoadSample) => number;
  max: number;
  text: (value: number) => string;
  warn?: boolean;
}) {
  const [place, setPlace] = useState<number>();
  const now = Date.now();
  const chosen = place === undefined ? undefined : nearest(samples, place, now);
  const path = linePath(samples, value, max, now, WIDTH, HEIGHT);
  const x = chosen === undefined ? 0 : along(chosen.at, now) * WIDTH;
  const y =
    chosen === undefined
      ? 0
      : HEIGHT - Math.min(1, value(chosen) / max) * HEIGHT;
  return (
    <div className="flex flex-col gap-1.5">
      <Line label={label} warn={warn && chosen === undefined}>
        {chosen === undefined
          ? current
          : `${text(value(chosen))}, ${elapsed(now - chosen.at)} ago`}
      </Line>
      <svg
        role="img"
        aria-label={`${label} over the last 5 minutes, now ${current}`}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className={cn(
          "w-full overflow-visible rounded-sm bg-foreground/5",
          warn ? "text-warning" : "text-foreground/70",
        )}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setPlace((event.clientX - box.left) / box.width);
        }}
        onPointerLeave={() => setPlace(undefined)}
      >
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {chosen === undefined ? null : (
          <>
            <line
              x1={x}
              x2={x}
              y1={0}
              y2={HEIGHT}
              className="stroke-foreground/30"
            />
            <circle cx={x} cy={y} r={2.5} fill="currentColor" />
          </>
        )}
      </svg>
    </div>
  );
}

/** Bytes as "1.2 GB", or "340 MB" below one. */
const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.round(bytes / 1024 ** 2)} MB`;

function Programs({ list }: { list: readonly ProgramLoad[] }) {
  return (
    <table className="w-full tabular-nums">
      <thead className="text-muted-foreground">
        <tr>
          <th className="pb-1 text-left font-normal">Using the most</th>
          <th className="w-12 pb-1 text-right font-normal">CPU</th>
          <th className="w-18 pb-1 text-right font-normal">RAM</th>
        </tr>
      </thead>
      <tbody>
        {list.map((item, index) => (
          <tr
            key={item.name}
            className={cn(index === list.length - 1 && "text-muted-foreground")}
          >
            <td className="max-w-0 truncate py-0.5">{item.name}</td>
            <td className="py-0.5 text-right">{Math.round(item.cpu)}%</td>
            <td className="py-0.5 text-right">{size(item.memory)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
