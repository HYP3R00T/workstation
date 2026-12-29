// What makes a coordinator's face move: news, a step of its work, and being opened.
import { type RefObject, useEffect, useRef, useState } from "react";
import type { FaceMood } from "@/components/faces/face-moods.ts";
import { type FaceHandle, HOP_MS } from "@/components/faces/LiveFace.tsx";

/** Where its eyes go from one step of its work to the next: all down, at what it works on. */
const AT_WORK = [
  [-0.7, 0.8],
  [0.5, 0.85],
  [-0.2, 0.95],
  [0.8, 0.6],
  [-0.8, 0.5],
] as const;

/** Looks elsewhere at each step, so work that stands still looks it; hops once when there is news for the owner. */
export function useNews(
  face: RefObject<FaceHandle | null>,
  { mood, step }: { mood: FaceMood; step?: string | undefined },
  /** Leave the hop to the other face on screen. */
  quiet = false,
): void {
  const steps = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step is the reason to look elsewhere.
  useEffect(() => {
    if (mood !== "working") return;
    const [x, y] = AT_WORK[steps.current++ % AT_WORK.length] ?? [0, 1];
    face.current?.look(x, y);
    return () => face.current?.look(0, 0);
  }, [face, mood, step]);
  const before = useRef(mood);
  useEffect(() => {
    if (before.current === mood) return;
    before.current = mood;
    if (!quiet && (mood === "asking" || mood === "pleased"))
      face.current?.hop();
  }, [face, mood, quiet]);
}

/**
 * Has its eyes follow the pointer while that is in `area`, and otherwise look to `rest` (1 is right). The face is
 * measured once each time the pointer comes in, or the page scrolled since.
 */
export function useGaze(
  face: RefObject<FaceHandle | null>,
  {
    area,
    middle,
    follows,
    rest = 0,
  }: {
    area: () => HTMLElement | null | undefined;
    /** The middle of the face on the screen. */
    middle: () => { x: number; y: number } | undefined;
    follows: boolean;
    /** Undefined while something else moves the eyes. */
    rest?: number | undefined;
  },
): void {
  const places = useRef({ area, middle });
  places.current = { area, middle };
  useEffect(() => {
    const home = () => {
      if (rest !== undefined) face.current?.look(rest, 0);
    };
    home();
    const around = places.current.area();
    if (!follows || around == null) return;
    let at: { x: number; y: number } | undefined;
    let frame = 0;
    const listening = new AbortController();
    const { signal } = listening;
    around.addEventListener(
      "pointermove",
      (event) => {
        if (frame !== 0 || event.pointerType === "touch") return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          at ??= places.current.middle();
          if (at === undefined) return;
          const x = event.clientX - at.x;
          const y = event.clientY - at.y;
          const far = Math.max(40, Math.hypot(x, y));
          face.current?.look(x / far, y / far);
        });
      },
      { passive: true, signal },
    );
    around.addEventListener(
      "scroll",
      () => {
        at = undefined;
      },
      { passive: true, signal },
    );
    around.addEventListener(
      "pointerleave",
      () => {
        cancelAnimationFrame(frame);
        frame = 0;
        at = undefined;
        home();
      },
      { signal },
    );
    return () => {
      listening.abort();
      cancelAnimationFrame(frame);
    };
  }, [face, follows, rest]);
}

/** True for a moment from `greet`: long enough for its hops and a smile. */
export function useJoy(): [joy: boolean, greet: (hops: number) => void] {
  const [joy, setJoy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const greet = useRef((hops: number) => {
    clearTimeout(timer.current);
    setJoy(true);
    timer.current = setTimeout(() => setJoy(false), HOP_MS * hops + 650);
  });
  return [joy, greet.current];
}
