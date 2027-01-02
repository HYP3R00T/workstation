// The computer's CPU and memory in the status bar: a line each and the number at its end, coloured by how high it is.
import type { LoadSample } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { useState } from "react";
import { LoadLine } from "@/components/LoadLine.tsx";
import { LEVEL_TEXT, type Level } from "@/lib/level.ts";
import { gigabytes, useMachine } from "@/state/core/machine.ts";
import { useShell } from "@/state/window/shell.ts";
import { MachinePopup } from "./MachinePopup.tsx";
import { Readout } from "./Readout.tsx";

export function MachineReadout() {
  const shell = useShell();
  const memory = useMachine(({ memoryTotal }) => memoryTotal);
  if (memory === undefined) return null;
  return (
    <Readout
      title="CPU and memory of this computer"
      align="end"
      wide
      className="gap-6 max-sm:hidden"
      onClick={() => shell.selectActivity("activity")}
      popup={() => <MachinePopup />}
    >
      <Load
        label="CPU"
        share={(sample) => sample.cpu}
        text={(share) => `${Math.round(share)}%`}
        // As wide as its widest, so that nothing beside it moves.
        className="min-w-[4ch]"
      />
      <Load
        label="RAM"
        share={(sample) => (sample.memory / memory) * 100}
        text={(share) => gigabytes((share / 100) * memory)}
        className="min-w-[7ch]"
      />
    </Readout>
  );
}

function Load({
  label,
  share,
  text,
  className,
}: {
  label: string;
  share: (sample: LoadSample) => number;
  text: (share: number) => string;
  className: string;
}) {
  const [words, setWords] = useState("");
  const [level, setLevel] = useState<Level>(0);
  return (
    <span className="flex items-center gap-2">
      {label}
      <LoadLine
        share={share}
        className="h-7 w-24 max-lg:w-16"
        onShown={(shown) => {
          setWords(text(shown.share));
          setLevel(shown.level);
        }}
      />
      <span
        className={cn(
          "text-left transition-colors duration-700",
          LEVEL_TEXT[level] || "text-foreground",
          className,
        )}
      >
        {words}
      </span>
    </span>
  );
}
