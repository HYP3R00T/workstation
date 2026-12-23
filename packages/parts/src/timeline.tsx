// A timeline: tracks with clips along a ruler, and where the playing is. Clips are dragged in time and to other tracks,
// made shorter at both ends, and stop at what is near. It tells what changed; keeping that is up to the screen.
import { cn, IconButton } from "@workstation/ui";
import { MinusIcon, PlusIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { clock, rulerStep, snapped } from "./clock.ts";
import { startDrag } from "./drag.ts";
import { MOVE_KEYS, useKeptFocus } from "./focus.ts";
import { type Tint, tintColor, tintFill } from "./tint.ts";

export type TimelineTrack = { id: string; title: string };
export type TimelineClip = {
  id: string | number;
  track: string;
  /** In seconds. */
  start: number;
  end: number;
  title: string;
  color?: Tint | undefined;
};
export type TimelineMarker = { at: number; label: string };
export type TimelinePlace = { track: string; start: number; end: number };

export type TimelineProps<Clip extends TimelineClip> = {
  tracks: readonly TimelineTrack[];
  clips: readonly Clip[];
  /** How long all of it is, in seconds; the last clip's end if absent. */
  duration?: number;
  /** Where the playing is. */
  time?: number;
  onSeek?(time: number): void;
  /** A clip was moved or made longer or shorter. Without it clips stay as they are. */
  onChange?(clip: Clip, to: TimelinePlace): void;
  onRemove?(clip: Clip): void;
  selected?: Clip["id"] | undefined;
  onSelect?(clip: Clip | undefined): void;
  markers?: readonly TimelineMarker[];
  /** The smallest step, in seconds, such as a frame's 1/30; a tenth if absent. */
  step?: number;
  /** What a clip shows; its title if absent. */
  clip?(clip: Clip): ReactNode;
  className?: string;
};

const TRACK = 44;
const RULER = 26;
const NAMES = 112;
const SNAP_PX = 8;
const MOST = 400;

export function Timeline<Clip extends TimelineClip>({
  tracks,
  clips,
  duration,
  time = 0,
  onSeek,
  onChange,
  onRemove,
  selected,
  onSelect,
  markers = [],
  step = 0.1,
  clip: draw = (clip) => clip.title,
  className,
}: TimelineProps<Clip>) {
  const box = useRef<HTMLDivElement>(null);
  const lanes = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  /** How many times longer than its place it is drawn. */
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<{ id: Clip["id"]; to: TimelinePlace }>();
  const keepFocus = useKeptFocus(box, "data-clip");
  const length = Math.max(
    duration ?? 0,
    ...(duration === undefined ? clips.map(({ end }) => end) : []),
    0.1,
  );
  const fit = Math.max(1, room - 8) / length;
  const px = fit * zoom;
  const furthest = Math.max(1, MOST / fit);

  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    const watch = new ResizeObserver(() =>
      setRoom(element.clientWidth - NAMES),
    );
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  /** Zooms so that the second under `x`, or in the middle, stays where it is. */
  const look = useRef<{ second: number; x: number }>(undefined);
  const scale = (by: number, x = room / 2) => {
    const element = box.current;
    if (element === null) return;
    look.current = { second: (element.scrollLeft + x) / px, x };
    setZoom((now) => Math.min(furthest, Math.max(1, now * by)));
  };
  const scaleNow = useRef(scale);
  scaleNow.current = scale;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once it is drawn at the new size
  useEffect(() => {
    if (look.current === undefined || box.current === null) return;
    box.current.scrollLeft = look.current.second * px - look.current.x;
    look.current = undefined;
  }, [px]);
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    // React's own wheel listener could not keep the page from zooming.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      scaleNow.current(
        Math.exp(-event.deltaY / 300),
        event.clientX - element.getBoundingClientRect().left - NAMES,
      );
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const round = (at: number) =>
    Number((Math.round(at / step) * step).toFixed(4));
  const within = (at: number) => Math.min(length, Math.max(0, at));
  const secondAt = (x: number) =>
    within((x - (lanes.current?.getBoundingClientRect().left ?? 0)) / px);

  const seek = (event: PointerEvent) => {
    if (onSeek === undefined || event.button !== 0) return;
    onSeek(secondAt(event.clientX));
    startDrag(event, {
      move: ({ x }) => onSeek(secondAt(x)),
      end: () => undefined,
    });
  };

  const trackAt = (y: number, from: string): string => {
    const top = (lanes.current?.getBoundingClientRect().top ?? 0) + RULER;
    return tracks[Math.floor((y - top) / TRACK)]?.id ?? from;
  };

  const grab = (
    event: PointerEvent,
    clip: Clip,
    part: "all" | "start" | "end",
  ) => {
    event.stopPropagation();
    onSelect?.(clip);
    if (onChange === undefined) return;
    const { track, start, end } = clip;
    const long = end - start;
    const points = [
      0,
      time,
      ...markers.map(({ at }) => at),
      ...clips.flatMap((other) =>
        other.id === clip.id ? [] : [other.start, other.end],
      ),
    ];
    const near = (at: number) => {
      const point = snapped(at, points, SNAP_PX / px);
      return point === at ? round(at) : point;
    };
    let to: TimelinePlace = { track, start, end };
    startDrag(event, {
      begin: () => setDrag({ id: clip.id, to }),
      move: ({ dx, y }) => {
        const by = dx / px;
        if (part === "start")
          to = {
            track,
            start: Math.max(0, Math.min(near(start + by), end - step)),
            end,
          };
        else if (part === "end")
          to = { track, start, end: Math.max(near(end + by), start + step) };
        else {
          // Whichever end is near something stops there.
          const first = near(start + by);
          const last = near(end + by) - long;
          const away = (at: number) => Math.abs(at - start - by);
          const begin = Math.max(0, away(last) < away(first) ? last : first);
          to = { track: trackAt(y, track), start: begin, end: begin + long };
        }
        setDrag({ id: clip.id, to });
      },
      end: (kept) => {
        setDrag(undefined);
        if (
          kept &&
          (to.track !== track || to.start !== start || to.end !== end)
        )
          onChange(clip, to);
      },
    });
  };

  const press = (event: KeyboardEvent, clip: Clip) => {
    if (event.key === "Enter") {
      event.preventDefault();
      return onSelect?.(clip);
    }
    if (
      (event.key === "Delete" || event.key === "Backspace") &&
      onRemove !== undefined
    ) {
      event.preventDefault();
      return onRemove(clip);
    }
    if (!event.shiftKey || onChange === undefined) return;
    const { track, start, end } = clip;
    const at = tracks.findIndex(({ id }) => id === track);
    // With Alt only its end moves.
    const shift = (by: number): TimelinePlace =>
      event.altKey
        ? { track, start, end: Math.max(start + step, round(end + by)) }
        : {
            track,
            start: Math.max(0, round(start + by)),
            end: Math.max(0, round(start + by)) + end - start,
          };
    const other = (by: number): TimelinePlace => ({
      track: tracks[at + by]?.id ?? track,
      start,
      end,
    });
    const moves: Record<string, () => TimelinePlace> = {
      ArrowLeft: () => shift(-step),
      ArrowRight: () => shift(step),
      ArrowUp: () => other(-1),
      ArrowDown: () => other(1),
    };
    const to = moves[event.key]?.();
    if (to === undefined) return;
    event.preventDefault();
    keepFocus(clip.id);
    onChange(clip, to);
  };

  const every = rulerStep(px);
  const width = length * px;
  return (
    <div className={cn("flex min-h-0 flex-col gap-1", className)}>
      <div className="flex items-center justify-end gap-0.5">
        <span className="mr-auto font-mono text-xs text-muted-foreground tabular-nums">
          {clock(time, 1)} / {clock(length, 1)}
        </span>
        <IconButton
          label="Zoom out"
          disabled={zoom <= 1}
          onClick={() => scale(1 / 1.5)}
        >
          <MinusIcon />
        </IconButton>
        <IconButton
          label="Zoom in"
          disabled={zoom >= furthest}
          onClick={() => scale(1.5)}
        >
          <PlusIcon />
        </IconButton>
      </div>
      <div ref={box} className="relative min-h-0 overflow-auto rounded-lg">
        <div className="flex w-max min-w-full">
          <div
            className="sticky left-0 z-20 shrink-0 bg-background"
            style={{ width: NAMES, paddingTop: RULER }}
          >
            {tracks.map((track) => (
              <div
                key={track.id}
                className="flex items-center truncate pr-3 text-xs text-muted-foreground"
                style={{ height: TRACK }}
              >
                <span className="truncate">{track.title}</span>
              </div>
            ))}
          </div>
          <div ref={lanes} className="relative" style={{ width: width + 8 }}>
            <div
              role="slider"
              aria-label="Time"
              aria-valuemin={0}
              aria-valuemax={length}
              aria-valuenow={time}
              aria-valuetext={clock(time, 1)}
              tabIndex={onSeek === undefined ? -1 : 0}
              onPointerDown={seek}
              onKeyDown={(event) => {
                const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                if (by === undefined) return;
                event.preventDefault();
                onSeek?.(within(time + by * (event.shiftKey ? 1 : step)));
              }}
              className="relative cursor-pointer touch-none overflow-hidden rounded-t-lg bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              style={{ height: RULER, width }}
            >
              {Array.from(
                { length: Math.floor(length / every) + 1 },
                (_, at) => at * every,
              ).map((at) => (
                <span
                  key={at}
                  className="absolute inset-y-0 border-l border-foreground/20 pt-0.5 pl-1 text-[10px] text-muted-foreground tabular-nums"
                  style={{ left: at * px }}
                >
                  {clock(at, every < 1 ? 1 : 0)}
                </span>
              ))}
            </div>
            {tracks.map((track, row) => (
              // biome-ignore lint/a11y/noStaticElementInteractions: the ruler above does it with the keyboard
              <div
                key={track.id}
                onPointerDown={(event) => {
                  onSelect?.(undefined);
                  seek(event);
                }}
                className={cn(row % 2 === 0 ? "bg-muted/40" : "bg-muted/20")}
                style={{ height: TRACK, width }}
              />
            ))}
            {clips.map((clip) => {
              const moving = drag?.id === clip.id;
              const { track, start, end } = moving ? drag.to : clip;
              const row = tracks.findIndex(({ id }) => id === track);
              if (row === -1) return null;
              const wide = Math.max(3, (end - start) * px);
              return (
                // biome-ignore lint/a11y/useSemanticElements: a clip may hold more than a button can
                <div
                  key={clip.id}
                  role="button"
                  tabIndex={0}
                  data-clip={clip.id}
                  aria-label={`${clip.title}, ${clock(start, 1)} – ${clock(end, 1)}`}
                  aria-pressed={selected === clip.id}
                  aria-keyshortcuts={`${MOVE_KEYS} Delete`}
                  onPointerDown={(event) => grab(event, clip, "all")}
                  onKeyDown={(event) =>
                    event.target === event.currentTarget && press(event, clip)
                  }
                  className={cn(
                    "absolute flex items-center overflow-hidden rounded-md border-l-3 px-2 text-xs outline-none select-none focus-visible:ring-2 focus-visible:ring-ring",
                    onChange !== undefined &&
                      "cursor-grab active:cursor-grabbing",
                    selected === clip.id && "ring-2 ring-primary",
                    moving && "z-10 opacity-80 shadow-md",
                  )}
                  style={{
                    top: RULER + row * TRACK + 4,
                    height: TRACK - 8,
                    left: start * px,
                    width: wide,
                    background: tintFill(clip.color),
                    borderColor: tintColor(clip.color),
                  }}
                >
                  <span className="truncate">{draw(clip)}</span>
                  {onChange === undefined || wide < 24 ? null : (
                    <>
                      <span
                        aria-hidden
                        onPointerDown={(event) => grab(event, clip, "start")}
                        className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize"
                      />
                      <span
                        aria-hidden
                        onPointerDown={(event) => grab(event, clip, "end")}
                        className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize"
                      />
                    </>
                  )}
                </div>
              );
            })}
            {markers.map((marker) => (
              <button
                key={`${marker.at} ${marker.label}`}
                type="button"
                title={`${clock(marker.at, 1)} ${marker.label}`}
                aria-label={`${clock(marker.at, 1)} ${marker.label}`}
                onClick={() => onSeek?.(marker.at)}
                className="absolute z-10 size-3 -translate-x-1/2 rotate-45 rounded-[3px] bg-warning outline-none focus-visible:ring-2 focus-visible:ring-ring"
                style={{ top: RULER - 9, left: marker.at * px }}
              />
            ))}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-destructive"
              style={{ left: within(time) * px }}
            >
              <span className="absolute -top-px -left-1 size-2.5 rounded-full bg-destructive" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
