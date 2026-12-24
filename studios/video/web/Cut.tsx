// Cutting a version: its kept pieces on a timeline, shortened at their ends, put in another order, split where the
// playing is and taken out. The player above skips what is left out, so the result is seen before it is made.
import { Timeline } from "@workstation/parts/timeline";
import { Button, IconButton } from "@workstation/ui";
import { ClapperboardIcon, SplitIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import {
  dragged,
  laid,
  lengthOf,
  type Piece,
  sourceAt,
  split,
  whole,
} from "../core/cut.ts";
import { clock, ctx } from "./ctx.ts";

export function Cut({
  video,
  title,
  pieces,
  duration,
  time,
  playing,
  onSeek,
  onProblem,
}: {
  video: string;
  title: string;
  pieces: readonly Piece[];
  /** Of the version, in seconds. */
  duration: number;
  /** Where the player is, in seconds of the version. */
  time: number;
  /** The piece that plays; -1 where nothing is kept. */
  playing: number;
  onSeek(piece: number, time: number): void;
  onProblem(error: unknown): void;
}) {
  const [chosen, setChosen] = useState<number>();
  const places = laid(pieces);
  const [piece, place] = [pieces[playing], places[playing]];
  const at =
    piece === undefined || place === undefined
      ? time >= (pieces.at(-1)?.to ?? 0)
        ? lengthOf(pieces)
        : 0
      : Math.min(
          place.end,
          Math.max(place.start, place.start + time - piece.from),
        );
  const keep = (next: readonly Piece[]) =>
    void ctx.actions.run("cut", { video, pieces: next }).catch(onProblem);
  const job = ctx.jobs
    .use()
    .find(
      ({ label, state }) =>
        label === `Render of ${title}` &&
        (state === "running" || state === "waiting"),
    );
  const splits = split(pieces, at);
  const changed =
    pieces.length !== 1 ||
    pieces[0]?.from !== 0 ||
    lengthOf(pieces) !== lengthOf(whole(duration));
  return (
    <section aria-label="Cut" className="flex flex-col gap-1">
      <Timeline
        tracks={[{ id: "video", title: "Kept" }]}
        clips={pieces.map(({ from, to }, index) => ({
          id: index,
          track: "video",
          start: places[index]?.start ?? 0,
          end: places[index]?.end ?? 0,
          title: `${clock(from)} – ${clock(to)}`,
          color: 1 as const,
        }))}
        duration={Math.max(duration, lengthOf(pieces))}
        time={at}
        onSeek={(next) => {
          const source = sourceAt(pieces, next);
          if (source !== undefined) onSeek(source.index, source.at);
        }}
        selected={chosen}
        onSelect={(clip) => setChosen(clip?.id as number | undefined)}
        onChange={(clip, to) => {
          setChosen(undefined);
          keep(dragged(pieces, clip.id as number, to, duration));
        }}
        onRemove={(clip) =>
          pieces.length > 1 && keep(pieces.toSpliced(clip.id as number, 1))
        }
      />
      <div className="flex items-center gap-1">
        <IconButton
          label="Split here"
          disabled={splits.length === pieces.length || job !== undefined}
          onClick={() => keep(splits)}
        >
          <SplitIcon className="rotate-90" />
        </IconButton>
        <IconButton
          label="Take the piece out"
          danger
          disabled={
            chosen === undefined || pieces.length < 2 || job !== undefined
          }
          onClick={() => {
            if (chosen === undefined) return;
            keep(pieces.toSpliced(chosen, 1));
            setChosen(undefined);
          }}
        >
          <Trash2Icon />
        </IconButton>
        <span className="flex-1 text-right text-muted-foreground text-xs tabular-nums">
          {job === undefined
            ? null
            : job.progress === undefined
              ? "Starting…"
              : `${Math.round(job.progress * 100)}%`}
        </span>
        {job === undefined ? (
          <>
            <IconButton label="Do not cut" onClick={() => keep([])}>
              <XIcon />
            </IconButton>
            <Button
              size="sm"
              disabled={!changed}
              onClick={() =>
                void ctx.actions.run("render", { video }).catch(onProblem)
              }
            >
              <ClapperboardIcon />
              Make the version
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void ctx.jobs.stop(job.id).catch(onProblem)}
          >
            Stop
          </Button>
        )}
      </div>
    </section>
  );
}
