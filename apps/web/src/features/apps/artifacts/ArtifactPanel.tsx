// A conversation's artifacts beside it: the one it is about now, or the list of them.
import { PanelHeader } from "@workstation/ui";
import { useEffect, useRef } from "react";
import { dropSelection } from "@/features/apps/studios/selection.ts";
import { useShell } from "@/state/window/shell.ts";
import { useTools } from "@/state/window/side-tools.ts";
import { ArtifactTile } from "./ArtifactTile.tsx";
import { ArtifactView } from "./ArtifactView.tsx";
import {
  pickArtifact,
  useArtifacts,
  useArtifactsOf,
  usePicked,
} from "./artifacts.ts";

export function ArtifactPanel({
  conversationId,
  inProject,
}: {
  conversationId: number;
  inProject: boolean;
}) {
  const artifacts = useArtifactsOf(conversationId);
  const all = useArtifacts();
  const picked = usePicked(conversationId);
  const { narrow } = useShell();
  const { close } = useTools(conversationId);
  const artifact =
    // One shown here may belong to another conversation since, which showed it later.
    all?.find((item) => item.id === picked?.id) ??
    (artifacts.length === 1 ? artifacts[0] : undefined);
  const id = artifact?.id;
  // What was pointed at goes with the one it is on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: leaving it is the reason.
  useEffect(() => dropSelection, [id]);
  const latest = useRef(close);
  latest.current = close;
  const none = artifact === undefined && artifacts.length === 0;
  // The last one was deleted.
  useEffect(() => {
    if (none) latest.current();
  }, [none]);
  const toList = () => pickArtifact(conversationId, undefined);
  if (artifact !== undefined)
    return (
      <ArtifactView
        key={artifact.id}
        artifact={artifact}
        n={picked?.n}
        onVersion={(n) => pickArtifact(conversationId, { id: artifact.id, n })}
        inProject={inProject}
        onBack={artifacts.length > 1 ? toList : undefined}
        {...(narrow ? { onLeave: close } : {})}
      />
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader title="Artifacts" />
      <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3 overflow-y-auto px-3 pb-3">
        {artifacts.map((item) => (
          <li key={item.id}>
            <ArtifactTile
              artifact={item}
              onClick={() => pickArtifact(conversationId, { id: item.id })}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
