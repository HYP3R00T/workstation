// This computer: what it is, and then how busy it is. What its system does not tell is left out.
import type { MachineFacts as Facts } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import {
  CpuIcon,
  GpuIcon,
  HardDriveIcon,
  MemoryStickIcon,
  MonitorIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { MachineFacts, speed } from "@/components/MachineFacts.tsx";
import { LEVEL_TEXT, levelOf } from "@/lib/level.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { useMachine } from "@/state/core/machine.ts";
import { MakerLogo } from "./MakerLogo.tsx";
import { forHow } from "./words.ts";

const whole = (bytes: number) => `${Math.round(bytes / 1024 ** 3)} GB`;

export function Computer() {
  const facts = useFetched<Facts>("/api/machine/facts").value;
  return (
    <section aria-labelledby="activity-computer">
      <h2
        id="activity-computer"
        className="flex h-13 items-center text-[15px] font-medium"
      >
        This computer
      </h2>
      {facts === undefined ? null : <System facts={facts} />}
      <div className="text-[13.5px]">
        <MachineFacts specs={(disk) => <Specs facts={facts} disk={disk} />} />
      </div>
    </section>
  );
}

function System({ facts }: { facts: Facts }) {
  const now = useNow(60_000);
  const { os, hostname, bootedAt, kernel, desktop } = facts;
  return (
    <div className="mb-3.5 flex items-center gap-3.5">
      <MakerLogo
        ids={[os.id, ...(os.like ?? [])]}
        other={MonitorIcon}
        className="size-11.5 shrink-0"
      />
      <div className="min-w-0 text-[13px] text-muted-foreground [&>*]:truncate">
        <div className="text-[17px] font-medium text-foreground">{os.name}</div>
        <div>
          {hostname}, up {forHow(now - bootedAt)}
        </div>
        <div title={kernel}>
          Kernel {/^\d+\.\d+/.exec(kernel)?.[0] ?? kernel}
          {desktop === undefined ? "" : `, ${desktop}`}
        </div>
      </div>
    </div>
  );
}

function Specs({
  facts,
  disk,
}: {
  facts: Facts | undefined;
  disk: { read: number; write: number } | undefined;
}) {
  const diskUsed = useMachine((machine) => machine.diskUsed);
  const diskTotal = useMachine((machine) => machine.diskTotal);
  const [card, ...others] = facts?.cards ?? [];
  return (
    <ul className="mb-1 flex flex-col gap-2.5">
      {facts === undefined ? null : (
        <Spec
          icon={
            <MakerLogo
              ids={[facts.cpu.name.split(" ", 1)[0]?.toLowerCase() ?? ""]}
              other={CpuIcon}
              className="size-5.5"
            />
          }
          name={facts.cpu.name.replace(/^(Intel|AMD) /, "")}
        >
          {[
            facts.cpu.cores === undefined
              ? undefined
              : `${facts.cpu.cores} cores`,
            `${facts.cpu.threads} threads`,
            facts.cpu.maxGhz === undefined
              ? undefined
              : `up to ${facts.cpu.maxGhz} GHz`,
          ]
            .filter(Boolean)
            .join(", ")}
        </Spec>
      )}
      {card === undefined ? null : (
        <Spec
          icon={
            <MakerLogo
              ids={[card.maker]}
              other={GpuIcon}
              className="size-5.5"
            />
          }
          name={card.name.replace(/^(NVIDIA|AMD) /, "")}
        >
          {[
            card.memory === undefined
              ? "Shares the memory"
              : whole(card.memory),
            ...others.map(({ name }) => name),
          ].join(", and ")}
        </Spec>
      )}
      {facts === undefined ? null : (
        <Spec
          icon={<MemoryStickIcon className="size-5" />}
          name={`${whole(facts.memory)} memory`}
        >
          {facts.swap === undefined ? "No swap" : `${whole(facts.swap)} swap`}
        </Spec>
      )}
      {diskUsed === undefined || diskTotal === undefined ? null : (
        <Spec
          icon={<HardDriveIcon className="size-5" />}
          name={`${whole(diskTotal)} disk`}
        >
          <span
            className={cn(LEVEL_TEXT[levelOf((diskUsed / diskTotal) * 100)])}
          >
            {whole(diskTotal - diskUsed)} free
          </span>
          {disk === undefined ? null : (
            <div>
              Reads {speed(disk.read)}, writes {speed(disk.write)}
            </div>
          )}
        </Spec>
      )}
    </ul>
  );
}

const Spec = ({
  icon,
  name,
  children,
}: {
  icon: ReactNode;
  name: string;
  children: ReactNode;
}) => (
  <li className="flex items-center gap-3.5">
    <span className="flex w-6 shrink-0 justify-center text-muted-foreground">
      {icon}
    </span>
    <div className="min-w-0 text-sm">
      {name}
      <div className="text-[13px] text-muted-foreground tabular-nums">
        {children}
      </div>
    </div>
  </li>
);
