// Draws the studios that stay loaded, each in its own place (kept-studios.ts), and lets go of them when they changed or
// when this computer needs its memory.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMachine } from "@/state/core/machine.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { drop, type Kept, keepAtMost, useKept } from "./kept-studios.ts";
import { type LoadedStudio, useStudios } from "./runtime.ts";
import { StudioFrame } from "./StudioFrame.tsx";

/** The share of memory in use from which none is kept out of sight. */
const MEMORY_SHORT = 0.9;

export function KeptStudios() {
  const { loaded } = useStudios();
  const kept = useKept();
  const machine = useMachine();
  const limit = Number(usePreferences().value("studios.keepLoaded"));
  const short =
    machine !== undefined &&
    machine.memoryUsed / machine.memoryTotal >= MEMORY_SHORT;
  useEffect(() => keepAtMost(short ? 0 : limit), [short, limit]);
  return kept.map((item) =>
    createPortal(
      <KeptStudio {...item} loaded={loaded[item.studio]} />,
      item.place,
      item.studio,
    ),
  );
}

function KeptStudio({
  studio,
  part,
  shown,
  loaded,
}: Kept & { loaded: LoadedStudio | undefined }) {
  // One that was switched off or built anew while it was out of sight opens anew.
  const run = useRef(loaded?.run);
  if (shown) run.current = loaded?.run;
  const old = !shown && (loaded === undefined || loaded.run !== run.current);
  useEffect(() => {
    if (old) drop(studio);
  }, [old, studio]);
  if (old || loaded === undefined) return null;
  return <StudioFrame studio={loaded} part={part} shown={shown} />;
}
