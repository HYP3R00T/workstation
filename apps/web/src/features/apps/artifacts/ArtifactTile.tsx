// An artifact in a list: how its newest version looks, its name, and when it changed.
import type { Artifact } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { PinIcon, ShapesIcon } from "lucide-react";
import { agoPhrase } from "@/lib/ago.ts";
import { pictureOf } from "./artifacts.ts";

/** How a version looks; the one before it until Core has a picture. */
export function ArtifactPicture({
  artifact,
  n,
  className,
}: {
  artifact: Artifact;
  n?: number;
  className?: string;
}) {
  const version = artifact.versions.findLast(
    (item) => item.picture === true && (n === undefined || item.n <= n),
  );
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden bg-muted text-muted-foreground",
        className,
      )}
    >
      {version === undefined ? (
        <ShapesIcon className="size-5" />
      ) : (
        <img
          src={pictureOf(artifact.id, version.n)}
          alt=""
          loading="lazy"
          className="size-full object-cover object-top"
        />
      )}
    </span>
  );
}

export function ArtifactTile({
  artifact,
  where,
  onClick,
}: {
  artifact: Artifact;
  /** The project or the thread it is from. */
  where?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full flex-col overflow-hidden rounded-xl bg-card text-left outline-none transition-shadow hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ArtifactPicture artifact={artifact} className="aspect-[16/10] w-full" />
      <span className="flex w-full flex-col gap-0.5 px-3 py-2.5">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <span className="min-w-0 truncate">{artifact.title}</span>
          {artifact.kept ? (
            <PinIcon
              role="img"
              aria-label="Kept"
              className="size-3 shrink-0 fill-current text-muted-foreground"
            />
          ) : null}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {where === undefined ? "" : `${where}, `}
          {agoPhrase(artifact.changedAt, Date.now())}
        </span>
      </span>
    </button>
  );
}
