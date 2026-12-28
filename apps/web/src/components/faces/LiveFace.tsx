// A face that reacts: the same drawing as Avatar's, with eyes that look, blink and change with the mood, and a body
// that hops. It only ever moves because it is told to, once: nothing loops, and a face at rest costs nothing.
import type { ProjectColor } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import {
  createElement,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from "react";
import { useProjectColor } from "@/components/ProjectIcon.tsx";
import { movesLess } from "@/lib/motion.ts";
import { type FaceMood, lookOf } from "./face-moods.ts";
import { type Drawn, eyeOf, faceParts } from "./face-parts.ts";

export type FaceHandle = {
  /** Turns the eyes: 1 is as far right or down as they go, -1 as far left or up. */
  look: (x: number, y: number) => void;
  hop: (times?: number) => void;
};

/** How far the eyes may go in a shape too narrow for the usual way, of the 100 a face is wide. */
const REACH: Record<string, number> = {
  column: 3,
  triangle: 4,
  egg: 5,
  diamond: 5,
};

export const HOP_MS = 430;
const HOP: Keyframe[] = [
  { transform: "none" },
  { transform: "scale(1.1, 0.86)", offset: 0.18 },
  {
    transform: "translateY(-11px) scale(0.94, 1.09)",
    offset: 0.45,
    easing: "ease-in",
  },
  { transform: "scale(1.08, 0.9)", offset: 0.74 },
  { transform: "none" },
];
const BLINK: Keyframe[] = [
  { transform: "scaleY(1)" },
  { transform: "scaleY(0.06)", offset: 0.45 },
  { transform: "scaleY(1)" },
];
const OPENING: Keyframe[] = [
  { transform: "scaleY(0.06)" },
  { transform: "scaleY(1)" },
];

const MOVE =
  "transition-transform ease-(--motion-ease) motion-reduce:transition-none";

function draw(items: Drawn[], colors: Record<string, string>): ReactNode {
  return items.map((item, index) => {
    const attributes = Object.fromEntries(
      Object.entries(item.attributes ?? {}).map(([name, value]) => [
        name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()),
        typeof value === "string" ? value : colors[value.name],
      ]),
    );
    return createElement(
      item.name,
      // The drawing of one kind never changes, so its order is its name.
      { ...attributes, key: index },
      ...(item.children === undefined ? [] : [draw(item.children, colors)]),
    );
  });
}

const HAPPY_UPSIDE_DOWN = "translate(0 17) scale(1 -1)";

/** The face, sized by `className` (default 1.5rem). */
export function LiveFace({
  avatar,
  color,
  mood,
  className,
  ref,
}: {
  avatar: string;
  color: ProjectColor;
  mood: FaceMood;
  className?: string;
  ref?: Ref<FaceHandle>;
}) {
  const parts = faceParts(avatar, useProjectColor(color));
  const look = lookOf(mood, parts.eye);
  const body = useRef<SVGGElement>(null);
  const gaze = useRef<SVGGElement>(null);
  const lids = useRef<(SVGGElement | null)[]>([]);
  const resting = mood === "asleep" || mood === "peeking";

  useImperativeHandle(ref, () => {
    const reach = REACH[parts.shape] ?? 7;
    return {
      look: (x, y) => {
        if (gaze.current === null) return;
        gaze.current.style.transform =
          resting || movesLess()
            ? "none"
            : `translate(${x * reach}px, ${y * reach * 0.8}px)`;
      },
      hop: (times = 1) => {
        if (!movesLess())
          body.current?.animate(HOP, {
            duration: HOP_MS,
            iterations: times,
            easing: "ease-out",
          });
      },
    };
  }, [parts.shape, resting]);

  // Other eyes come in as from a blink.
  const eyes = look.eyes.join();
  const before = useRef(eyes);
  useLayoutEffect(() => {
    if (before.current === eyes) return;
    before.current = eyes;
    if (resting && gaze.current !== null) gaze.current.style.transform = "none";
    if (movesLess()) return;
    for (const lid of lids.current) lid?.animate(OPENING, { duration: 110 });
  }, [eyes, resting]);

  // One blink some seconds after the owner did something, then none until they do again: it is not left running.
  useEffect(() => {
    if (resting) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = new AbortController();
    const wait = () => {
      const stirred = new AbortController();
      const stir = () => {
        stirred.abort();
        timer = setTimeout(
          () => {
            if (!movesLess())
              for (const lid of lids.current)
                lid?.animate(BLINK, { duration: 160 });
            wait();
          },
          3000 + Math.random() * 4500,
        );
      };
      const signal = AbortSignal.any([stirred.signal, started.signal]);
      for (const event of ["pointermove", "keydown"])
        window.addEventListener(event, stir, { passive: true, signal });
    };
    wait();
    return () => {
      started.abort();
      clearTimeout(timer);
    };
  }, [resting]);

  return (
    <svg
      viewBox="0 0 84 84"
      fill="none"
      aria-hidden
      className={cn("size-6 shrink-0 overflow-visible select-none", className)}
    >
      {/* Everything turns and stretches around the middle of the face's foot. */}
      <g transform="translate(42 78)">
        <g ref={body}>
          <g
            className={cn(MOVE, "duration-350")}
            style={{ transform: look.body ?? "none" }}
          >
            <g
              transform={`translate(-50 -86) rotate(${parts.rotate} 50 50) translate(50 50) scale(${parts.scale}) translate(-50 -50)`}
            >
              {draw([parts.body], parts.colors)}
              <g transform={parts.eyesAt}>
                <g
                  ref={gaze}
                  className={cn(MOVE, "duration-(--motion-duration)")}
                >
                  {parts.eyes.map((x, index) => {
                    const kind = look.eyes[index] ?? parts.eye;
                    return (
                      <g
                        key={x}
                        transform={`translate(${x + 8} 8) scale(${parts.eyeScale})`}
                      >
                        <g
                          ref={(lid) => {
                            lids.current[index] = lid;
                          }}
                        >
                          <g
                            className={cn(MOVE, "duration-100")}
                            style={{ transform: `scaleY(${look.open})` }}
                          >
                            <g transform="translate(-8 -8)">
                              {kind === "shut" ? (
                                <g transform={HAPPY_UPSIDE_DOWN}>
                                  {draw(eyeOf("happy"), parts.colors)}
                                </g>
                              ) : (
                                draw(eyeOf(kind), parts.colors)
                              )}
                            </g>
                          </g>
                        </g>
                      </g>
                    );
                  })}
                </g>
              </g>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
