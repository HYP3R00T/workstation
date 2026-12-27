// An artifact in the chat, where the agent showed it: a press opens that version beside the chat, or over the window
// where there is no room beside it.
import { useContext } from "react";
import { useShell } from "@/state/shell.ts";
import { PaneContext, useOpenToolbox } from "@/state/toolbox.ts";
import { ArtifactPicture } from "./ArtifactTile.tsx";
import { newestOf, pickArtifact, useArtifacts, whole } from "./artifacts.ts";

export function ArtifactCard({ id, version }: { id: string; version: number }) {
  const all = useArtifacts();
  const shell = useShell();
  const inPane = useContext(PaneContext) !== undefined;
  const openToolbox = useOpenToolbox();
  if (all === undefined) return null;
  const artifact = all.find((item) => item.id === id);
  if (artifact === undefined)
    return (
      <p className="text-xs text-muted-foreground">
        This artifact was deleted.
      </p>
    );
  const newest = version === newestOf(artifact);
  const open = () => {
    const picked = { id, n: newest ? undefined : version };
    if (shell.narrow || !(inPane || shell.conversationPanes))
      return whole.set(picked);
    pickArtifact(artifact.conversationId, picked);
    openToolbox("artifact");
  };
  return (
    <button
      type="button"
      onClick={open}
      aria-label={`Open ${artifact.title}, version ${version}`}
      className="flex w-full max-w-sm items-center gap-3 overflow-hidden rounded-xl bg-muted/50 pr-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ArtifactPicture artifact={artifact} n={version} className="h-16 w-24" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium">{artifact.title}</span>
        <span className="text-xs text-muted-foreground">
          Version {version}
          {newest ? ", newest" : ""}
        </span>
      </span>
    </button>
  );
}
