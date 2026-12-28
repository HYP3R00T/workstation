// Every artifact, the one changed last first. A press opens it beside the chat it came from, or beside this list when
// that chat is gone.
import type { Artifact, Workspace } from "@workstation/protocol";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FilterBox,
  InfoTip,
  PageHeader,
  Segmented,
} from "@workstation/ui";
import { ShapesIcon } from "lucide-react";
import { useState } from "react";
import { useShell } from "@/state/window/shell.ts";
import { placeOf } from "@/state/workspace/workspace.ts";
import { ArtifactTile } from "./ArtifactTile.tsx";
import { ArtifactView } from "./ArtifactView.tsx";
import { artifactShown, type Picked, useArtifacts } from "./artifacts.ts";

export function ArtifactsPage({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (conversationId: number) => void;
}) {
  const all = useArtifacts();
  const shell = useShell();
  const [beside, setBeside] = useState<Picked>();
  const [words, setWords] = useState("");
  const [only, setOnly] = useState<"all" | "kept">("all");
  const where = ({ conversationId }: Artifact) => {
    const { project, conversation } = placeOf(workspace, conversationId);
    return project?.name ?? conversation?.title ?? "Its chat is gone";
  };
  const open = ({ id, conversationId }: Artifact) => {
    const { conversation } = placeOf(workspace, conversationId);
    if (conversation === undefined) return setBeside({ id });
    onOpen(conversationId);
    artifactShown({ id, conversationId, open: true, asked: true });
  };
  const wanted = words.trim().toLowerCase();
  const shown = all?.filter(
    (item) =>
      (only === "all" || item.kept === true) &&
      `${item.title} ${where(item)}`.toLowerCase().includes(wanted),
  );
  const chosen = all?.find((item) => item.id === beside?.id);
  const page = (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          <span key="here" className="flex items-center gap-1.5">
            Artifacts
            <InfoTip label="About artifacts">
              Pages agents made for you to look at. None is in a project. One
              you don't keep is deleted after 30 days without a change.
            </InfoTip>
          </span>,
        ]}
        actions={
          all === undefined || all.length === 0 ? undefined : (
            <>
              <FilterBox
                label="Filter artifacts"
                value={words}
                onChange={setWords}
                className="w-44 max-sm:w-28"
              />
              <Segmented
                label="Which"
                value={only}
                onChange={setOnly}
                options={[
                  { value: "all", label: "All" },
                  { value: "kept", label: "Kept" },
                ]}
              />
            </>
          )
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-5">
        {shown === undefined ? (
          <p className="text-sm text-muted-foreground">Reading…</p>
        ) : all?.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ShapesIcon />
              </EmptyMedia>
              <EmptyTitle>No artifacts yet</EmptyTitle>
              <EmptyDescription>
                Ask an agent to show you a mock-up, some ideas or slides.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">None found</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
            {shown.map((item) => (
              <li key={item.id}>
                <ArtifactTile
                  artifact={item}
                  where={where(item)}
                  onClick={() => open(item)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
  return (
    <div className="relative flex h-full min-h-0">
      {page}
      {chosen === undefined ? null : (
        <div
          className={
            shell.narrow
              ? "absolute inset-y-0 right-0 z-20 w-[88%] bg-sidebar shadow-xl"
              : "w-1/2 min-w-0 bg-sidebar"
          }
        >
          <ArtifactView
            key={chosen.id}
            artifact={chosen}
            n={beside?.n}
            onVersion={(n) => setBeside({ id: chosen.id, n })}
            inProject={false}
            canPoint={false}
            onClose={() => setBeside(undefined)}
          />
        </div>
      )}
    </div>
  );
}
