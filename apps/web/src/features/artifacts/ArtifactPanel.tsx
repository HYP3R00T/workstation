// A conversation's artifacts beside it: the one it is about now, or the list of them.
import { IconButton, PanelHeader } from "@workstation/ui";
import { XIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { dropSelection } from "@/features/studios/selection.ts";
import { useShell } from "@/state/shell.ts";
import { useToolbox } from "@/state/toolbox.ts";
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
  backToToolbox = true,
}: {
  conversationId: number;
  inProject: boolean;
  /** It is a view of a toolbox, which the list leads back to. */
  backToToolbox?: boolean;
}) {
  const artifacts = useArtifactsOf(conversationId);
  const all = useArtifacts();
  const picked = usePicked(conversationId);
  const toolbox = useToolbox();
  const now = useShell();
  const shell = useRef(now);
  shell.current = now;
  const { open } = toolbox;
  useEffect(() => {
    if (!open) return;
    const { widen } = shell.current;
    widen(true);
    return () => widen(false);
  }, [open]);
  const artifact =
    // One shown here may belong to another conversation since, which showed it later.
    all?.find((item) => item.id === picked?.id) ??
    (artifacts.length === 1 ? artifacts[0] : undefined);
  const id = artifact?.id;
  // What was pointed at goes with the one it is on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: leaving it is the reason.
  useEffect(() => dropSelection, [id]);
  const close = () => {
    // Before it shuts, so that it opens again as wide as it was.
    shell.current.widen(false);
    toolbox.toggle(false);
    toolbox.setView(undefined);
  };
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
        onClose={close}
        {...(now.narrow ? { onLeave: close } : {})}
      />
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader
        title="Artifacts"
        {...(backToToolbox
          ? {
              onBack: () => toolbox.setView(undefined),
              backLabel: "Back to the toolbox",
            }
          : {})}
        actions={
          <IconButton label="Close" onClick={close}>
            <XIcon />
          </IconButton>
        }
      />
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
