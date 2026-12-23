// A player for a video or a sound, with markers on its bar. Space plays, the arrows go 5 seconds (with Shift one), and
// "," and "." one frame. A ref lets the screen play, pause and go to a time.
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  IconButton,
  Slider,
} from "@workstation/ui";
import {
  MaximizeIcon,
  PauseIcon,
  PlayIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import {
  type PointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { clock } from "./clock.ts";
import { startDrag } from "./drag.ts";
import { type Tint, tintColor } from "./tint.ts";

export type PlayerMarker = {
  id: string | number;
  at: number;
  label: string;
  color?: Tint | undefined;
};
export type PlayerHandle = {
  play(): void;
  pause(): void;
  seek(time: number): void;
  time(): number;
  playing(): boolean;
};

export type PlayerProps<Marker extends PlayerMarker> = {
  /** From `ctx.mediaUrl(path)`. */
  src: string;
  /** `video` if absent. */
  kind?: "video" | "audio";
  markers?: readonly Marker[];
  /** A marker was chosen; it goes to its time by itself. */
  onMarker?(marker: Marker): void;
  /** Where it is, as it plays, about twenty times a second. */
  onTime?(time: number): void;
  onLength?(seconds: number): void;
  ref?: Ref<PlayerHandle>;
  className?: string;
};

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const FRAME = 1 / 30;

export function Player<Marker extends PlayerMarker>(
  props: PlayerProps<Marker>,
) {
  // Another file starts anew.
  return <One key={props.src} {...props} />;
}

function One<Marker extends PlayerMarker>({
  src,
  kind = "video",
  markers = [],
  onMarker,
  onTime,
  onLength,
  ref,
  className,
}: PlayerProps<Marker>) {
  const box = useRef<HTMLElement>(null);
  const media = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [problem, setProblem] = useState(false);

  const measure = () => {
    const seconds = media.current?.duration ?? Number.NaN;
    if (!Number.isFinite(seconds)) return;
    setLength(seconds);
    onLength?.(seconds);
  };
  // A file that is there at once is read before anything listens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when it is drawn
  useEffect(measure, []);

  const at = (next: number) => {
    setTime(next);
    onTime?.(next);
  };
  const tell = useRef(at);
  tell.current = at;
  // The browser tells it only four times a second, which is too seldom to cut by.
  useEffect(() => {
    if (!playing) return;
    const tick = setInterval(
      () => tell.current(media.current?.currentTime ?? 0),
      50,
    );
    return () => clearInterval(tick);
  }, [playing]);
  const seek = (to: number) => {
    const element = media.current;
    if (element === null) return;
    const end = Number.isFinite(element.duration) ? element.duration : to;
    element.currentTime = Math.min(end, Math.max(0, to));
    at(element.currentTime);
  };
  const play = () => void media.current?.play().catch(() => setPlaying(false));
  const turn = () => (playing ? media.current?.pause() : play());
  useImperativeHandle(ref, () => ({
    play,
    pause: () => media.current?.pause(),
    seek,
    time: () => media.current?.currentTime ?? 0,
    playing: () => media.current?.paused === false,
  }));

  const press = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as Element;
    // A button's own keys, and the volume's.
    if (event.key === " " && target.closest("button") !== null) return;
    if (target.closest("[data-volume]") !== null) return;
    const now = media.current?.currentTime ?? 0;
    const far = event.shiftKey ? 1 : 5;
    const to = {
      ArrowLeft: now - far,
      ArrowRight: now + far,
      ",": now - FRAME,
      ".": now + FRAME,
      Home: 0,
      End: length,
    }[event.key];
    if (to === undefined && event.key !== " " && event.key !== "k") return;
    event.preventDefault();
    if (to === undefined) return turn();
    if (event.key === "," || event.key === ".") media.current?.pause();
    seek(to);
  };

  const timeAt = (x: number) => {
    const place = bar.current?.getBoundingClientRect();
    return place === undefined || place.width === 0
      ? 0
      : Math.min(1, Math.max(0, (x - place.left) / place.width)) * length;
  };
  const scrub = (event: PointerEvent) => {
    if (event.button !== 0 || length === 0) return;
    const again = playing;
    media.current?.pause();
    seek(timeAt(event.clientX));
    startDrag(event, {
      move: ({ x }) => seek(timeAt(x)),
      end: () => undefined,
    });
    window.addEventListener("pointerup", () => again && play(), { once: true });
  };
  const share = (seconds: number) =>
    `${length === 0 ? 0 : Math.min(1, seconds / length) * 100}%`;

  return (
    <section
      ref={box}
      aria-label={kind === "video" ? "Video" : "Sound"}
      onKeyDown={press}
      className={cn(
        "flex min-h-0 flex-col gap-1.5 text-sm [&:fullscreen]:bg-black [&:fullscreen]:p-3 [&:fullscreen]:text-white",
        className,
      )}
    >
      {/* biome-ignore lint/a11y/useMediaCaption: the files people make have none */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Space and the button below do it with the keyboard */}
      <video
        ref={media}
        src={src}
        playsInline
        preload="metadata"
        onClick={turn}
        onPlay={() => setPlaying(true)}
        onPause={(event) => {
          setPlaying(false);
          at(event.currentTarget.currentTime);
        }}
        onError={() => setProblem(true)}
        onLoadedMetadata={(event) => {
          event.currentTarget.playbackRate = speed;
          event.currentTarget.volume = volume;
        }}
        // Some files tell their length only as they are read.
        onDurationChange={measure}
        className={cn(
          "min-h-0 w-full flex-1 rounded-lg bg-black object-contain",
          kind === "audio" && "hidden",
        )}
      />
      {problem ? (
        <p role="alert" className="text-destructive">
          This file cannot be played.
        </p>
      ) : null}
      <div
        ref={bar}
        role="slider"
        aria-label="Time"
        aria-valuemin={0}
        aria-valuemax={length}
        aria-valuenow={time}
        aria-valuetext={`${clock(time)} of ${clock(length)}`}
        tabIndex={0}
        onPointerDown={scrub}
        className="group relative h-5 shrink-0 cursor-pointer touch-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="absolute inset-x-0 top-2 h-1 overflow-hidden rounded-full bg-muted-foreground/25">
          <span
            className="block h-full bg-primary"
            style={{ width: share(time) }}
          />
        </span>
        <span
          className="absolute top-1 size-3 -translate-x-1/2 rounded-full bg-primary"
          style={{ left: share(time) }}
        />
        {length === 0
          ? null
          : markers.map((marker) => (
              <button
                key={marker.id}
                type="button"
                title={`${clock(marker.at, 1)} ${marker.label}`}
                aria-label={`${clock(marker.at, 1)} ${marker.label}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => {
                  seek(marker.at);
                  onMarker?.(marker);
                }}
                className="absolute top-0.5 h-4 w-1.5 -translate-x-1/2 rounded-full ring-2 ring-background outline-none hover:scale-125 focus-visible:ring-ring"
                style={{
                  left: share(marker.at),
                  background:
                    marker.color === undefined
                      ? "var(--warning)"
                      : tintColor(marker.color),
                }}
              />
            ))}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <IconButton label={playing ? "Pause" : "Play"} onClick={turn}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </IconButton>
        <span className="px-1 font-mono text-xs tabular-nums opacity-70">
          {clock(time, 1)} / {clock(length, 1)}
        </span>
        <span className="flex-1" />
        <IconButton
          label={volume === 0 ? "Sound on" : "Sound off"}
          onClick={() => {
            const next = volume === 0 ? 1 : 0;
            setVolume(next);
            if (media.current !== null) media.current.volume = next;
          }}
        >
          {volume === 0 ? <VolumeXIcon /> : <Volume2Icon />}
        </IconButton>
        <span data-volume className="w-20">
          <Slider
            aria-label="Volume"
            value={[volume * 100]}
            onValueChange={(next) => {
              const to = (Array.isArray(next) ? (next[0] ?? 0) : next) / 100;
              setVolume(to);
              if (media.current !== null) media.current.volume = to;
            }}
          />
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                variant="ghost"
                aria-label="Speed"
                className="tabular-nums"
              />
            }
          >
            {speed}×
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={String(speed)}
              onValueChange={(next) => {
                setSpeed(Number(next));
                if (media.current !== null)
                  media.current.playbackRate = Number(next);
              }}
            >
              {SPEEDS.map((item) => (
                <DropdownMenuRadioItem key={item} value={String(item)}>
                  {item}×
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {kind === "audio" || !document.fullscreenEnabled ? null : (
          <IconButton
            label="Full screen"
            onClick={() =>
              document.fullscreenElement === null
                ? void box.current?.requestFullscreen()
                : void document.exitFullscreen()
            }
          >
            <MaximizeIcon />
          </IconButton>
        )}
      </div>
    </section>
  );
}
