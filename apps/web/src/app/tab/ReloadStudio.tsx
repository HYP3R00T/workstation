// Reloads the studio on screen from its files, beside its chat: for a screen that shows an old or a broken state. Core
// reloads a studio by itself when its files change, so this is only for when that was not enough.
import { ErrorLine, IconButton } from "@workstation/ui";
import { RefreshCwIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { reloadStudio, useStudios } from "@/features/apps/studios/runtime.ts";

/** The button, and the line that says why it did not work, for the bar to place. */
export function useStudioReload(studio: string): {
  button: ReactNode;
  problem: ReactNode;
} {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{
    studio: string;
    version: number | undefined;
    why: string;
  }>();
  // What went wrong counts until a newer build is on screen, whoever made it.
  const version = useStudios().loaded[studio]?.version;
  const reload = async () => {
    setBusy(true);
    setFailed(undefined);
    const why = await reloadStudio(studio).finally(() => setBusy(false));
    if (why !== undefined) setFailed({ studio, version, why });
  };
  return {
    button: (
      <IconButton
        label="Reload the studio"
        busy={busy}
        disabled={busy}
        onClick={() => void reload()}
      >
        <RefreshCwIcon />
      </IconButton>
    ),
    problem:
      failed?.studio === studio && failed.version === version ? (
        <ErrorLine className="max-h-32 shrink-0 overflow-y-auto px-3 pb-2 break-words">
          {failed.why}
        </ErrorLine>
      ) : null,
  };
}
