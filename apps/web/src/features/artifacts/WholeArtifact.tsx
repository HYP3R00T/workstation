// An artifact over the whole window: on a narrow one, and where its chat is gone.
import type { Workspace } from "@workstation/protocol";
import { placeOf } from "@/state/workspace.ts";
import { ArtifactView } from "./ArtifactView.tsx";
import { useArtifacts, whole } from "./artifacts.ts";

const close = () => whole.set(undefined);

export function WholeArtifact({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const shown = whole.use();
  const artifact = useArtifacts()?.find((item) => item.id === shown?.id);
  if (artifact === undefined) return null;
  const { conversation, project } = placeOf(workspace, artifact.conversationId);
  return (
    <ArtifactView
      key={artifact.id}
      alone
      artifact={artifact}
      n={shown?.n}
      onVersion={(n) => whole.set({ id: artifact.id, n })}
      inProject={project !== undefined}
      canPoint={conversation !== undefined}
      onClose={close}
    />
  );
}
