// The logo of a program agents run on, at the size of an icon in a menu, a switch or the status bar.
import type { RunsOn } from "@/state/settings/mode.ts";
import { ProviderLogo } from "./ProviderLogo.tsx";

export function ModeIcon({ mode }: { mode: RunsOn }) {
  return (
    <ProviderLogo
      provider={mode}
      name={mode}
      // pi's logo fills its square and Claude Code's is wide, so pi's is drawn smaller to look the same size.
      className={mode === "pi" ? "mx-0.5 size-3" : ""}
    />
  );
}
