// The computer's load in full, for the status bar's pop-up and the Activity page: CPU and memory over the last five
// minutes, the disk, and what uses the most. Core lists programs only while this is open.
import type {
  LoadSample,
  MachineDetail,
  ProgramLoad,
} from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { type ReactNode, useEffect, useState } from "react";
import { LEVEL_TEXT, type Level, levelOf } from "@/lib/level.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { addReadings } from "@/state/core/load-readings.ts";
import { gigabytes, memoryText, useMachine } from "@/state/core/machine.ts";
import { LoadLine } from "./LoadLine.tsx";

/** The disk in whole gigabytes: "188 of 512 GB free". */
const freeText = (used: number, total: number) =>
  `${Math.round((total - used) / 1024 ** 3)} of ${Math.round(total / 1024 ** 3)} GB free`;

export function MachineFacts() {
  const memoryTotal = useMachine((machine) => machine.memoryTotal);
  const diskUsed = useMachine((machine) => machine.diskUsed);
  const diskTotal = useMachine((machine) => machine.diskTotal);
  const detail = useFetched<MachineDetail>("/api/machine/detail", 5000).value;
  const history = detail?.history;
  useEffect(() => {
    if (history !== undefined) addReadings(history);
  }, [history]);
  if (memoryTotal === undefined) return null;
  return (
    <div className="flex flex-col gap-3">
      <Graph
        label="CPU"
        share={(sample) => sample.cpu}
        text={(share) => `${Math.round(share)}%`}
      />
      <Graph
        label="Memory"
        share={(sample) => (sample.memory / memoryTotal) * 100}
        text={(share) => memoryText((share / 100) * memoryTotal, memoryTotal)}
      />
      {detail?.work === undefined ? null : (
        <div className="flex flex-col gap-1">
          <Line
            label="Agents and studios"
            level={
              detail.work.most === undefined
                ? 0
                : levelOf((detail.work.used / detail.work.most) * 100)
            }
          >
            {detail.work.most === undefined
              ? gigabytes(detail.work.used)
              : memoryText(detail.work.used, detail.work.most)}
          </Line>
          {detail.work.short ? (
            <span className="text-muted-foreground">
              New background work waits until some is free.
            </span>
          ) : null}
        </div>
      )}
      {diskUsed === undefined || diskTotal === undefined ? null : (
        <Line label="Disk" level={levelOf((diskUsed / diskTotal) * 100)}>
          {freeText(diskUsed, diskTotal)}
        </Line>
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
  level,
  children,
}: {
  label: string;
  level: Level;
  children: ReactNode;
}) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", LEVEL_TEXT[level])}>{children}</span>
    </div>
  );
}

/** A line over the last five minutes; the pointer on it shows one moment's value in place of the present one. */
function Graph({
  label,
  share,
  text,
}: {
  label: string;
  share: (sample: LoadSample) => number;
  text: (share: number) => string;
}) {
  const [words, setWords] = useState("");
  const [when, setWhen] = useState("");
  const [level, setLevel] = useState<Level>(0);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-2">
        {label}
        <span className="text-muted-foreground tabular-nums">{when}</span>
        <span
          className={cn(
            "ml-auto font-medium text-lg tabular-nums leading-7 tracking-tight transition-colors duration-700",
            LEVEL_TEXT[level],
          )}
        >
          {words}
        </span>
      </div>
      <LoadLine
        large
        share={share}
        label={`${label} over the last 5 minutes`}
        className="h-18 w-full cursor-crosshair"
        onShown={(shown) => {
          setWords(text(shown.share));
          setLevel(shown.level);
          setWhen(
            shown.ago === undefined ? "" : `${secondsAgo(shown.ago)} ago`,
          );
        }}
      />
    </div>
  );
}

/** "42s", "2m 5s". */
function secondsAgo(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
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
