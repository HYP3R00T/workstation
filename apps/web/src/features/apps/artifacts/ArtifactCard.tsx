// An artifact in the chat, where the agent showed it: a press opens that version beside the chat.
import { useTools } from "@/state/window/side-tools.ts";
import { ArtifactPicture } from "./ArtifactTile.tsx";
import { newestOf, pickArtifact, useArtifacts } from "./artifacts.ts";

export function ArtifactCard({
  id,
  version,
  conversationId,
}: {
  id: string;
  version: number;
  /** The conversation it is drawn in, beside which it opens. */
  conversationId: number | undefined;
}) {
  const all = useArtifacts();
  const tools = useTools(conversationId);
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
    pickArtifact(conversationId ?? artifact.conversationId, {
      id,
      n: newest ? undefined : version,
    });
    tools.open("artifact");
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
