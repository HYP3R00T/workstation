// Home's scene: a pixel-art place shown in the look for the part of the day, one of eight from dawn to night, fading
// into the next as the clock moves on. "Your own" shows one picture the owner uploaded, the same at every hour. The
// places are drawn in code (pixel-painter.ts); the picture is kept in this browser (own-picture.ts). "Sand", the default,
// is a photo that ships with the app (sand.webp).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useOwnPicture } from "./own-picture.ts";
import {
  type Picture,
  type Place,
  paintedPlace,
  paintPlace,
  type Slot,
  slotOf,
} from "./pixel-scene.ts";

export type SceneId = Place | "sand" | "own" | "none";

/** Workstation's own photo: black sand at Karekare, New Zealand, by Adrien Olichon on Unsplash (credited in About). */
export const SAND_PICTURE = new URL("./sand.webp", import.meta.url).href;

export const SCENES: { id: SceneId; title: string }[] = [
  { id: "sand", title: "Sand" },
  { id: "city", title: "City" },
  { id: "mountains", title: "Mountains" },
  { id: "coast", title: "Coast" },
  { id: "hills", title: "Hills" },
  { id: "own", title: "Your own" },
  { id: "none", title: "None" },
];

export function partOfDay(date: Date): string {
  const day = date.toLocaleDateString(undefined, { weekday: "long" });
  const hour = date.getHours();
  const part =
    hour < 5
      ? "night"
      : hour < 12
        ? "morning"
        : hour < 17
          ? "afternoon"
          : hour < 21
            ? "evening"
            : "night";
  return `${day} ${part}`;
}

/** The line above Home's greeting, such as "Sunday morning · 4:40 PM". */
export function dayAndTime(date: Date): string {
  return `${partOfDay(date)} · ${date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

function useSlot(): Slot {
  const [slot, setSlot] = useState(() => slotOf(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setSlot(slotOf(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);
  return slot;
}

/** One place at one part of the day, drawn at its own size and scaled up with hard pixel edges. */
export function PixelPlace({
  place,
  slot,
  className,
  fade = false,
}: {
  place: Place;
  slot: Slot;
  className?: string;
  /** Fades in over two seconds when it appears. */
  fade?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  // Before the first draw, so that a place painted earlier is there at once.
  useLayoutEffect(() => {
    const show = (picture: Picture) => {
      const element = canvas.current;
      if (element === null) return;
      element.width = picture.width;
      element.height = picture.height;
      element
        .getContext("2d")
        ?.putImageData(
          new ImageData(picture.data, picture.width, picture.height),
          0,
          0,
        );
      if (fade) requestAnimationFrame(() => setVisible(true));
      else setVisible(true);
    };
    const look = { place, slot };
    const before = paintedPlace(look);
    if (before === undefined) return paintPlace(look, show);
    show(before);
  }, [place, slot, fade]);
  return (
    <canvas
      ref={canvas}
      width={480}
      height={270}
      className={className}
      style={{
        imageRendering: "pixelated",
        opacity: visible ? 1 : 0,
        transition: fade ? "opacity 2s ease" : undefined,
      }}
    />
  );
}

// Centred: on a wide, short Home the sky and the skyline both stay in view, the water cut at the fold.
const COVER = "absolute inset-0 size-full object-cover object-center";

export function Scene({ scene }: { scene: SceneId }) {
  const slot = useSlot();
  const own = useOwnPicture();
  // The look before this one stays underneath while the new one fades in over it.
  const [shown, setShown] = useState({ slot, before: slot });
  if (shown.slot !== slot) setShown({ slot, before: shown.slot });
  return (
    <div className="relative size-full overflow-hidden" aria-hidden>
      {/* Softly out of focus and a little dimmed, so the greeting and the box over it read; a little larger, so the
          blurred edges stay outside. */}
      <div className="absolute -inset-3 blur-[3px]">
        {scene === "sand" ? (
          <img src={SAND_PICTURE} alt="" className={COVER} />
        ) : scene === "own" ? (
          own === undefined ? null : (
            <img src={own} alt="" className={COVER} />
          )
        ) : scene === "none" ? null : (
          <>
            <PixelPlace place={scene} slot={shown.before} className={COVER} />
            <PixelPlace
              key={shown.slot}
              place={scene}
              slot={shown.slot}
              className={COVER}
              fade={shown.before !== shown.slot}
            />
          </>
        )}
      </div>
      {scene === "none" ? null : (
        <div className="absolute inset-0 bg-background/20" />
      )}
      {/* The bottom fades into the page, so the cards below sit on calm ground. */}
      <div className="absolute inset-x-0 bottom-0 h-24 bg-linear-to-b from-transparent to-background" />
    </div>
  );
}
