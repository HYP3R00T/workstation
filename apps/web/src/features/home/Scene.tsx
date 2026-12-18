// Home's scene: a place lit by the real time of day. The sky follows the hour (dawn, day, dusk, night), the sun or
// the moon crosses it, stars come out at night, and a city's windows light up after dark. Drawn as one SVG from a
// fixed seed, so the same scene always looks the same; it re-draws each minute.
import { type ReactNode, useEffect, useState } from "react";

export type SceneId = "city" | "mountains" | "hills" | "coast" | "none";

export const SCENES: { id: SceneId; title: string }[] = [
  { id: "city", title: "City" },
  { id: "mountains", title: "Mountains" },
  { id: "hills", title: "Hills" },
  { id: "coast", title: "Coast" },
  { id: "none", title: "None" },
];

export type Phase = "dawn" | "day" | "dusk" | "night";

export function phaseOf(date: Date): Phase {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour >= 5 && hour < 7.5) return "dawn";
  if (hour >= 7.5 && hour < 17.5) return "day";
  if (hour >= 17.5 && hour < 20) return "dusk";
  return "night";
}

/** "Thursday night", "Monday morning": the day and its part. */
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

const SKY: Record<Phase, [string, string, string]> = {
  dawn: ["#2b2f5c", "#c86b7a", "#f2b27a"],
  day: ["#3d7fd1", "#7fb3e8", "#cfe4f5"],
  dusk: ["#1f1d47", "#7a3b6b", "#e48a5b"],
  night: ["#05060f", "#0d1130", "#1d2350"],
};

/** Land colours, back to front, per phase. */
const LAND: Record<Phase, [string, string, string]> = {
  dawn: ["#3b3556", "#2a2540", "#1a1729"],
  day: ["#6f8fa8", "#4f6d84", "#2f4658"],
  dusk: ["#3a2848", "#271b34", "#160f20"],
  night: ["#151a33", "#0e1226", "#080a17"],
};

/** A small fixed random source, so the scene is the same every time. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const W = 1440;
const H = 640;

export function Scene({ scene }: { scene: SceneId }) {
  const now = useMinute();
  const phase = phaseOf(now);
  const [top, middle, bottom] = SKY[phase];
  const hour = now.getHours() + now.getMinutes() / 60;
  // The sun crosses from 6 to 18, the moon from 18 to 6; each rides an arc across the sky.
  const sunUp = hour >= 6 && hour < 18;
  const progress = sunUp ? (hour - 6) / 12 : ((hour + 6) % 24) / 12;
  const bodyX = 120 + progress * (W - 240);
  // Kept below the top fifth: Home's picture is cut from the top on a short window.
  const bodyY = 400 - Math.sin(progress * Math.PI) * 220;
  const random = seeded(7);
  const stars =
    phase === "night" || phase === "dusk"
      ? Array.from({ length: 140 }, () => ({
          x: random() * W,
          y: random() * 380,
          r: random() * 1.1 + 0.3,
          o: random() * 0.6 + (phase === "night" ? 0.3 : 0.05),
        }))
      : [];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMax slice"
      className="size-full"
      aria-hidden
    >
      <defs>
        <linearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="0.6" stopColor={middle} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
        <radialGradient id="scene-glow">
          <stop
            offset="0"
            stopColor={sunUp ? "#fff4d6" : "#f4f1e8"}
            stopOpacity="0.55"
          />
          <stop
            offset="1"
            stopColor={sunUp ? "#fff4d6" : "#f4f1e8"}
            stopOpacity="0"
          />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#scene-sky)" />
      {stars.map((star) => (
        <circle
          key={`${star.x}-${star.y}`}
          cx={star.x}
          cy={star.y}
          r={star.r}
          fill="#fff"
          opacity={star.o}
        />
      ))}
      <circle cx={bodyX} cy={bodyY} r={80} fill="url(#scene-glow)" />
      <circle
        cx={bodyX}
        cy={bodyY}
        r={sunUp ? 26 : 20}
        fill={sunUp ? (phase === "day" ? "#fff8e1" : "#ffd29a") : "#f3efe2"}
      />
      {scene === "city" ? (
        <City phase={phase} />
      ) : scene === "mountains" ? (
        <Mountains phase={phase} />
      ) : scene === "hills" ? (
        <Hills phase={phase} />
      ) : scene === "coast" ? (
        <Coast phase={phase} />
      ) : null}
      {/* The bottom fades into the page, so the cards below sit on calm ground. */}
      <defs>
        <linearGradient id="scene-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--background)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--background)" stopOpacity="1" />
        </linearGradient>
      </defs>
      <rect y={H - 90} width={W} height={90} fill="url(#scene-fade)" />
    </svg>
  );
}

function City({ phase }: { phase: Phase }) {
  const random = seeded(42);
  // A skyline on the horizon, not a wall: low buildings, few small windows, so the question above stays the subject.
  const lit =
    phase === "night"
      ? 0.16
      : phase === "dusk"
        ? 0.1
        : phase === "dawn"
          ? 0.05
          : 0;
  const rows: { fill: string; tall: number; low: number }[] = [
    { fill: LAND[phase][0], tall: 170, low: 70 },
    { fill: LAND[phase][1], tall: 120, low: 50 },
    { fill: LAND[phase][2], tall: 70, low: 30 },
  ];
  const shapes: ReactNode[] = [];
  for (const [row, layer] of rows.entries()) {
    let x = -20;
    while (x < W) {
      const width = 34 + random() * 60;
      const height = layer.low + random() * layer.tall;
      const y = H - 40 - height;
      shapes.push(
        <rect
          key={`b-${row}-${x}`}
          x={x}
          y={y}
          width={width}
          height={H - y}
          fill={layer.fill}
        />,
      );
      if (lit > 0 && row < 2)
        for (let wy = y + 8; wy < H - 50; wy += 11)
          for (let wx = x + 5; wx < x + width - 6; wx += 8)
            if (random() < lit)
              shapes.push(
                <rect
                  key={`w-${row}-${wx}-${wy}`}
                  x={wx}
                  y={wy}
                  width={2.5}
                  height={3.5}
                  fill="#ffd98a"
                  opacity={(row === 0 ? 0.35 : 0.55) + random() * 0.35}
                />,
              );
      x += width + 1 + random() * 4;
    }
  }
  return <g>{shapes}</g>;
}

function ridge(seed: number, base: number, rough: number, step: number) {
  const random = seeded(seed);
  let path = `M0 ${H} L0 ${base}`;
  for (let x = 0; x <= W; x += step) {
    path += ` L${x} ${base - random() * rough}`;
  }
  return `${path} L${W} ${H} Z`;
}

function Mountains({ phase }: { phase: Phase }) {
  return (
    <g>
      <path d={ridge(3, 420, 220, 90)} fill={LAND[phase][0]} />
      <path d={ridge(5, 500, 160, 70)} fill={LAND[phase][1]} />
      <path d={ridge(9, 570, 90, 50)} fill={LAND[phase][2]} />
    </g>
  );
}

function Hills({ phase }: { phase: Phase }) {
  return (
    <g>
      <path
        d={`M0 ${H} L0 470 Q 360 380 720 460 T 1440 430 L1440 ${H} Z`}
        fill={LAND[phase][0]}
      />
      <path
        d={`M0 ${H} L0 540 Q 420 450 860 530 T 1440 500 L1440 ${H} Z`}
        fill={LAND[phase][1]}
      />
      <path
        d={`M0 ${H} L0 600 Q 500 540 1000 590 T 1440 570 L1440 ${H} Z`}
        fill={LAND[phase][2]}
      />
    </g>
  );
}

function Coast({ phase }: { phase: Phase }) {
  const sea =
    phase === "day" ? "#3a6f9e" : phase === "night" ? "#0b1030" : "#3d2c55";
  return (
    <g>
      <rect y={470} width={W} height={H - 470} fill={sea} />
      {Array.from({ length: 12 }, (_, index) => (
        <rect
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed decoration
          key={index}
          x={200 + index * 90}
          y={490 + (index % 4) * 18}
          width={60}
          height={1.5}
          fill="#fff"
          opacity={0.18}
        />
      ))}
      <path
        d={`M0 ${H} L0 520 Q 180 470 360 540 L420 ${H} Z`}
        fill={LAND[phase][2]}
      />
    </g>
  );
}
