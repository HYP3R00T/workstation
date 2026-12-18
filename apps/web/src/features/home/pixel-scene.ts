// Home's pixel-art places, drawn by hand in code at 384×216 and shown scaled up with hard pixel edges. Each place has
// eight looks, one for each part of the day: the same buildings, ridges and trees under a different sky and light.
// The sky is banded with ordered dithering, as pixel art does it; everything comes from a fixed seed, so a place
// looks the same every time it is drawn.
import { CITY_H, CITY_W, paintCity } from "./pixel-city.ts";
import { LIGHTS as KIT_LIGHTS } from "./pixel-kit.ts";

export const PIXEL_W = 384;
export const PIXEL_H = 216;

export type Slot =
  | "dawn"
  | "morning"
  | "midday"
  | "afternoon"
  | "golden"
  | "dusk"
  | "evening"
  | "night";

export const SLOTS: readonly Slot[] = [
  "dawn",
  "morning",
  "midday",
  "afternoon",
  "golden",
  "dusk",
  "evening",
  "night",
];

export type Place = "city" | "mountains" | "coast" | "hills";

/** The part of the day at `date`, by the clock. */
export function slotOf(date: Date): Slot {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour < 5) return "night";
  if (hour < 7) return "dawn";
  if (hour < 10) return "morning";
  if (hour < 14) return "midday";
  if (hour < 17) return "afternoon";
  if (hour < 18.5) return "golden";
  if (hour < 20) return "dusk";
  if (hour < 22.5) return "evening";
  return "night";
}

type RGB = readonly [number, number, number];

const hex = (value: string): RGB => [
  Number.parseInt(value.slice(1, 3), 16),
  Number.parseInt(value.slice(3, 5), 16),
  Number.parseInt(value.slice(5, 7), 16),
];

const mix = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

/** How one part of the day lights a place. */
type Light = {
  /** Sky from the top to the horizon. */
  sky: [RGB, RGB, RGB, RGB];
  /** What far land fades into. */
  haze: RGB;
  /** The nearest land's colour. */
  near: RGB;
  /** Edges that face the light. */
  rim: RGB;
  /** The sun or the moon: where, how big, its colour and its glow. */
  body: {
    x: number;
    y: number;
    r: number;
    color: RGB;
    glow: RGB;
    moon: boolean;
  };
  stars: number;
  /** How many windows and lamps are lit, 0 to 1. */
  lit: number;
  cloud: RGB;
  cloudLit: RGB;
  water: RGB;
  snow: RGB;
};

const LIGHTS: Record<Slot, Light> = {
  dawn: {
    sky: [hex("#2a2d5e"), hex("#6a4f86"), hex("#d07a8a"), hex("#f5b98a")],
    haze: hex("#b88aa0"),
    near: hex("#2c2440"),
    rim: hex("#f3a98a"),
    body: {
      x: 0.2,
      y: 0.66,
      r: 9,
      color: hex("#ffd9a8"),
      glow: hex("#f8b88f"),
      moon: false,
    },
    stars: 0.25,
    lit: 0.35,
    cloud: hex("#8a6a96"),
    cloudLit: hex("#f6b8a0"),
    water: hex("#5d4f7c"),
    snow: hex("#f0c4c4"),
  },
  morning: {
    sky: [hex("#4f8fd8"), hex("#7fb2e6"), hex("#b9d6ee"), hex("#f1e3cf")],
    haze: hex("#a9c2db"),
    near: hex("#33475e"),
    rim: hex("#f6dcb0"),
    body: {
      x: 0.28,
      y: 0.38,
      r: 9,
      color: hex("#fff6d8"),
      glow: hex("#ffe9b8"),
      moon: false,
    },
    stars: 0,
    lit: 0.04,
    cloud: hex("#d9e4f0"),
    cloudLit: hex("#ffffff"),
    water: hex("#5f8fbf"),
    snow: hex("#f4f6fb"),
  },
  midday: {
    sky: [hex("#2f74cf"), hex("#4f92e0"), hex("#8cbcea"), hex("#cfe5f7")],
    haze: hex("#9dbbd9"),
    near: hex("#2f4a5c"),
    rim: hex("#ffffff"),
    body: {
      x: 0.5,
      y: 0.14,
      r: 9,
      color: hex("#fffbea"),
      glow: hex("#e8f3ff"),
      moon: false,
    },
    stars: 0,
    lit: 0,
    cloud: hex("#e6eef7"),
    cloudLit: hex("#ffffff"),
    water: hex("#3f7fc4"),
    snow: hex("#ffffff"),
  },
  afternoon: {
    sky: [hex("#3a78c9"), hex("#5d97d9"), hex("#9fc3e6"), hex("#e6dccb")],
    haze: hex("#a8bdd2"),
    near: hex("#33465a"),
    rim: hex("#fbe6c0"),
    body: {
      x: 0.7,
      y: 0.3,
      r: 9,
      color: hex("#fff3d0"),
      glow: hex("#ffe7bd"),
      moon: false,
    },
    stars: 0,
    lit: 0.02,
    cloud: hex("#dfe6ee"),
    cloudLit: hex("#fffaf0"),
    water: hex("#4f86bd"),
    snow: hex("#fbf7ef"),
  },
  golden: {
    sky: [hex("#4a5fa8"), hex("#9a7fb0"), hex("#f0a878"), hex("#ffd38a")],
    haze: hex("#d9a17f"),
    near: hex("#3a2b3c"),
    rim: hex("#ffc47a"),
    body: {
      x: 0.78,
      y: 0.6,
      r: 10,
      color: hex("#ffe2a0"),
      glow: hex("#ffb86e"),
      moon: false,
    },
    stars: 0,
    lit: 0.12,
    cloud: hex("#b88aa0"),
    cloudLit: hex("#ffc98e"),
    water: hex("#8a6f8f"),
    snow: hex("#ffd9b0"),
  },
  dusk: {
    sky: [hex("#1c1d4a"), hex("#4a3470"), hex("#b0507a"), hex("#f08a5e")],
    haze: hex("#8a4f78"),
    near: hex("#1f1630"),
    rim: hex("#f0906a"),
    body: {
      x: 0.86,
      y: 0.76,
      r: 10,
      color: hex("#ffb27a"),
      glow: hex("#f0785e"),
      moon: false,
    },
    stars: 0.3,
    lit: 0.55,
    cloud: hex("#5a3a66"),
    cloudLit: hex("#f0906e"),
    water: hex("#4a3466"),
    snow: hex("#d98fa0"),
  },
  evening: {
    sky: [hex("#0b0e2a"), hex("#182050"), hex("#2f3a78"), hex("#5a4f8a")],
    haze: hex("#3a3f72"),
    near: hex("#0f1226"),
    rim: hex("#6f78b8"),
    body: {
      x: 0.24,
      y: 0.3,
      r: 7,
      color: hex("#f3efe0"),
      glow: hex("#8a92c8"),
      moon: true,
    },
    stars: 0.75,
    lit: 0.85,
    cloud: hex("#252b5a"),
    cloudLit: hex("#4a5290"),
    water: hex("#1a2150"),
    snow: hex("#8f98cc"),
  },
  night: {
    sky: [hex("#04050f"), hex("#090c24"), hex("#121a3e"), hex("#1f2a58")],
    haze: hex("#1d2550"),
    near: hex("#07091a"),
    rim: hex("#4a5590"),
    body: {
      x: 0.68,
      y: 0.2,
      r: 7,
      color: hex("#f6f2e4"),
      glow: hex("#5a6aa8"),
      moon: true,
    },
    stars: 1,
    lit: 0.5,
    cloud: hex("#141a3a"),
    cloudLit: hex("#2c3568"),
    water: hex("#0c1236"),
    snow: hex("#6a76b0"),
  },
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (value) => (value + 0.5) / 16,
);
const threshold = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)] ?? 0.5;

/** A small fixed random source. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

class Canvas {
  readonly data: Uint8ClampedArray<ArrayBuffer> = new Uint8ClampedArray(
    new ArrayBuffer(PIXEL_W * PIXEL_H * 4),
  );
  set(x: number, y: number, color: RGB): void {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= PIXEL_W || py >= PIXEL_H) return;
    const at = (py * PIXEL_W + px) * 4;
    this.data[at] = color[0];
    this.data[at + 1] = color[1];
    this.data[at + 2] = color[2];
    this.data[at + 3] = 255;
  }
  get(x: number, y: number): RGB {
    const px = Math.min(PIXEL_W - 1, Math.max(0, Math.round(x)));
    const py = Math.min(PIXEL_H - 1, Math.max(0, Math.round(y)));
    const at = (py * PIXEL_W + px) * 4;
    return [this.data[at] ?? 0, this.data[at + 1] ?? 0, this.data[at + 2] ?? 0];
  }
  /** A pixel of `color` over what is there, kept only where the dither lets `amount` through. */
  dither(x: number, y: number, color: RGB, amount: number): void {
    if (amount > threshold(x, y)) this.set(x, y, color);
  }
  rect(x: number, y: number, w: number, h: number, color: RGB): void {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.set(x + i, y + j, color);
  }
  /** Fills each column from its height down to `bottom`. */
  column(x: number, top: number, bottom: number, color: RGB): void {
    for (let y = Math.round(top); y < bottom; y++) this.set(x, y, color);
  }
}

/** The sky in dithered bands down to the horizon, the sun or moon with its glow, stars and clouds. */
function sky(canvas: Canvas, light: Light, horizon: number, seed: number) {
  const stops = light.sky;
  for (let y = 0; y < PIXEL_H; y++) {
    const t = Math.min(1, y / horizon) * (stops.length - 1);
    // Six bands between each pair of stops, dithered into each other.
    const fine = t * 6;
    const band = Math.floor(fine);
    const frac = fine - band;
    const at = (n: number) => {
      const s = n / 6;
      const i = Math.min(stops.length - 2, Math.floor(s));
      return mix(stops[i] as RGB, stops[i + 1] as RGB, s - i);
    };
    const upper = at(band);
    const lower = at(band + 1);
    for (let x = 0; x < PIXEL_W; x++)
      canvas.set(x, y, frac > threshold(x, y) ? lower : upper);
  }
  const random = seeded(seed);
  for (let i = 0; i < Math.round(light.stars * 260); i++) {
    const x = Math.floor(random() * PIXEL_W);
    const y = Math.floor(random() * horizon * 0.85);
    const bright = random();
    const base = canvas.get(x, y);
    canvas.set(
      x,
      y,
      mix(base, [255, 255, 245], 0.35 + bright * 0.6 * light.stars),
    );
    if (bright > 0.97 && light.stars > 0.6) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        canvas.set(
          x + dx,
          y + dy,
          mix(canvas.get(x + dx, y + dy), [220, 225, 255], 0.45),
        );
    }
  }
  const body = light.body;
  const bx = Math.round(body.x * PIXEL_W);
  const by = Math.round(body.y * horizon);
  for (let y = by - body.r * 5; y <= by + body.r * 5; y++)
    for (let x = bx - body.r * 5; x <= bx + body.r * 5; x++) {
      const d = Math.hypot(x - bx, y - by);
      if (d <= body.r) continue;
      const fall = 1 - (d - body.r) / (body.r * 4);
      if (fall > 0)
        canvas.dither(x, y, mix(canvas.get(x, y), body.glow, 0.5), fall * 0.9);
    }
  for (let y = by - body.r; y <= by + body.r; y++)
    for (let x = bx - body.r; x <= bx + body.r; x++) {
      const d = Math.hypot(x - bx, y - by);
      if (d > body.r) continue;
      if (body.moon) {
        // A crescent: the disc minus a second disc a little to the side.
        const shadow = Math.hypot(
          x - (bx + body.r * 0.55),
          y - (by - body.r * 0.2),
        );
        canvas.set(
          x,
          y,
          shadow < body.r * 0.85
            ? mix(canvas.get(x, y), body.color, 0.12)
            : body.color,
        );
      } else
        canvas.set(
          x,
          y,
          d > body.r - 1.2 ? mix(body.color, body.glow, 0.5) : body.color,
        );
    }
  // Clouds: clusters of round puffs, lit along the top and shaded along the bottom.
  const count = 5;
  for (let c = 0; c < count; c++) {
    const cx = (c / count) * PIXEL_W + random() * 60 - 10;
    const cy = horizon * (0.18 + random() * 0.45);
    const puffs = Array.from(
      { length: 4 + Math.floor(random() * 4) },
      (_, i) => ({
        x: cx + i * (5 + random() * 4),
        y: cy - random() * 4,
        r: 3 + random() * 5,
      }),
    );
    const left = Math.min(...puffs.map((p) => p.x - p.r));
    const right = Math.max(...puffs.map((p) => p.x + p.r));
    const flat = Math.max(...puffs.map((p) => p.y)) + 2;
    for (let y = Math.floor(cy - 12); y <= flat; y++)
      for (let x = Math.floor(left); x <= right; x++) {
        const inside = puffs.some(
          (p) => Math.hypot(x - p.x, (y - p.y) * 1.3) <= p.r,
        );
        if (!inside) continue;
        const top = puffs.some(
          (p) =>
            Math.hypot(x - p.x, (y - 2 - p.y) * 1.3) > p.r &&
            Math.hypot(x - p.x, (y - p.y) * 1.3) <= p.r,
        );
        canvas.set(
          x,
          y,
          top
            ? light.cloudLit
            : y >= flat - 1
              ? mix(light.cloud, light.haze, 0.3)
              : light.cloud,
        );
      }
  }
}

/** Heights along x: a few waves of fixed seed, between `base - rough` and `base + rough`. */
function ridge(seed: number, base: number, rough: number, scale = 1): number[] {
  const random = seeded(seed);
  const waves = Array.from({ length: 5 }, (_, i) => ({
    f: ((i + 1) * (0.6 + random() * 0.8) * scale) / 60,
    p: random() * Math.PI * 2,
    a: 1 / (i + 1.3),
  }));
  const sum = waves.reduce((total, wave) => total + wave.a, 0);
  return Array.from({ length: PIXEL_W }, (_, x) => {
    const value = waves.reduce(
      (total, wave) => total + Math.sin(x * wave.f + wave.p) * wave.a,
      0,
    );
    return Math.round(base - (value / sum) * rough);
  });
}

/** A mountain range: sharp summits at [x, height], with a rough edge between them. */
function summits(seed: number, peaks: [number, number][]): number[] {
  const random = seeded(seed);
  const rough = Array.from({ length: PIXEL_W }, () => Math.floor(random() * 3));
  return Array.from({ length: PIXEL_W }, (_, x) => {
    const height = Math.max(
      ...peaks.map(
        ([at, h]) => h - Math.abs(x - at) * (0.9 + ((at * 7) % 5) / 10),
      ),
    );
    return Math.round(
      150 - Math.max(18, height) - (rough[x] ?? 0) + (x % 7 === 0 ? 1 : 0),
    );
  });
}

/** Land at a depth: 0 nearest, 1 farthest, fading into the haze. */
const landAt = (light: Light, depth: number) =>
  mix(light.near, light.haze, depth);

/** A layer of land with a lit rim along its top edge. */
function land(
  canvas: Canvas,
  light: Light,
  heights: number[],
  bottom: number,
  depth: number,
) {
  const color = landAt(light, depth);
  const rim = mix(color, light.rim, 0.35 * (1 - depth * 0.5));
  heights.forEach((top, x) => {
    canvas.column(x, top, bottom, color);
    const previous = heights[x - 1] ?? top;
    // The edge facing the sun is lit; a rise from the left catches it.
    if (previous >= top) canvas.set(x, top, rim);
  });
}

/** Water from `top` down: the land above it reflected, rippled and darkened, with a trail under the sun or moon. */
function water(canvas: Canvas, light: Light, top: number) {
  for (let y = top; y < PIXEL_H; y++) {
    const depth = y - top;
    const ripple = Math.round(Math.sin(y * 1.7) * (1 + depth / 25));
    for (let x = 0; x < PIXEL_W; x++) {
      const source = canvas.get(x + ripple, top - depth - 1);
      const color = mix(source, light.water, 0.45 + Math.min(0.3, depth / 120));
      canvas.set(x, y, color);
    }
    // Light streaks on the surface.
    for (let x = (y * 37) % 23; x < PIXEL_W; x += 23 + ((y * 13) % 17))
      if (depth % 3 === 1)
        canvas.set(x, y, mix(canvas.get(x, y), light.rim, 0.25));
  }
  const bx = Math.round(light.body.x * PIXEL_W);
  for (let y = top + 1; y < PIXEL_H; y++) {
    const width = 3 + (y - top) / 6;
    for (let x = Math.round(bx - width); x <= bx + width; x++) {
      if ((x + y * 3) % 4 !== 0 && y % 2 === 0) continue;
      const fall = 1 - Math.abs(x - bx) / width;
      canvas.dither(
        x,
        y,
        mix(canvas.get(x, y), light.body.color, 0.7),
        fall * 0.8,
      );
    }
  }
}

const WARM: RGB = hex("#ffd27a");

function mountains(canvas: Canvas, light: Light) {
  const horizon = 160;
  sky(canvas, light, horizon, 31);
  const peaks = summits(41, [
    [40, 62],
    [118, 44],
    [196, 70],
    [262, 52],
    [338, 60],
  ]);
  land(canvas, light, peaks, horizon, 0.7);
  // Snow on the summits, ragged at its lower edge.
  peaks.forEach((top, x) => {
    for (let y = top; y < top + 18 && y < 100; y++)
      canvas.dither(
        x,
        y,
        y === top ? mix(light.snow, light.rim, 0.3) : light.snow,
        (100 - y) / 26,
      );
  });
  // The shaded side of each summit: right of a peak, the slope falls away from the light.
  peaks.forEach((top, x) => {
    if ((peaks[x + 1] ?? top) > top && (peaks[x - 1] ?? top) <= top) return;
    if ((peaks[x - 1] ?? top) < top)
      for (let y = top + 1; y < top + 22; y++)
        canvas.dither(x, y, mix(canvas.get(x, y), light.near, 0.35), 0.5);
  });
  land(canvas, light, ridge(43, 122, 26, 1.3), horizon, 0.48);
  land(canvas, light, ridge(47, 146, 12, 2), horizon, 0.26);
  // Pines along the shore.
  const random = seeded(53);
  for (let x = 0; x < PIXEL_W; x += 3 + Math.floor(random() * 6)) {
    const h = 7 + Math.floor(random() * 12);
    const color = mix(light.near, light.haze, 0.08);
    for (let j = 0; j < h; j++) {
      const half = Math.floor((j / h) * 3.2 + (j % 3 === 2 ? 1 : 0));
      canvas.rect(x - half, horizon - h + j, half * 2 + 1, 1, color);
    }
  }
  canvas.rect(0, horizon, PIXEL_W, 2, light.near);
  water(canvas, light, horizon + 2);
}

function coast(canvas: Canvas, light: Light) {
  const horizon = 128;
  sky(canvas, light, horizon, 61);
  // Open sea to the horizon, the sun's trail on it.
  water(canvas, light, horizon);
  for (let y = horizon; y < PIXEL_H; y++)
    for (let x = 0; x < PIXEL_W; x++) {
      const depth = (y - horizon) / (PIXEL_H - horizon);
      canvas.set(
        x,
        y,
        mix(canvas.get(x, y), mix(light.water, light.near, depth * 0.5), 0.55),
      );
    }
  for (let y = horizon + 2; y < PIXEL_H; y += 3)
    for (let x = (y * 29) % 31; x < PIXEL_W; x += 31 + ((y * 7) % 19))
      canvas.rect(
        x,
        y,
        3 + ((x + y) % 4),
        1,
        mix(canvas.get(x, y), light.rim, 0.3),
      );
  const bx = Math.round(light.body.x * PIXEL_W);
  for (let y = horizon + 1; y < PIXEL_H; y++) {
    const width = 2 + (y - horizon) / 4;
    for (let x = Math.round(bx - width); x <= bx + width; x++)
      if ((x + y) % 3 === 0)
        canvas.dither(
          x,
          y,
          light.body.color,
          (1 - Math.abs(x - bx) / width) * 0.85,
        );
  }
  // A headland on the right with a lighthouse.
  const cliff = Array.from({ length: PIXEL_W }, (_, x) =>
    x < 250
      ? PIXEL_H
      : Math.round(112 + Math.max(0, 300 - x) * 0.9 + Math.sin(x / 7) * 2),
  );
  cliff.forEach((top, x) => {
    if (top >= PIXEL_H) return;
    const face = mix(light.near, light.haze, 0.12);
    canvas.column(x, top, PIXEL_H, face);
    canvas.set(x, top, mix(face, light.rim, 0.45));
    for (let y = top + 6; y < PIXEL_H; y += 5)
      if ((x * 7 + y) % 11 === 0)
        canvas.rect(x, y, 2, 1, mix(face, light.near, 0.5));
  });
  const lx = 330;
  const base = cliff[lx] ?? 120;
  const tower = mix(hex("#e8e2d6"), light.near, 0.35);
  for (let j = 0; j < 30; j++) {
    const half = 3 - Math.floor(j / 12);
    canvas.rect(
      lx - half,
      base - j,
      half * 2 + 1,
      1,
      Math.floor(j / 6) % 2 === 0
        ? tower
        : mix(hex("#c0504d"), light.near, 0.35),
    );
  }
  canvas.rect(lx - 3, base - 34, 7, 4, mix(light.near, light.haze, 0.2));
  canvas.rect(
    lx - 2,
    base - 33,
    5,
    2,
    light.lit > 0.3 ? WARM : mix(tower, light.rim, 0.3),
  );
  canvas.rect(lx - 2, base - 36, 5, 2, mix(hex("#c0504d"), light.near, 0.4));
  // After dark its beam reaches out to sea: a narrow cone that fades with distance.
  if (light.body.moon)
    for (let x = 150; x < lx - 4; x++) {
      const spread = (lx - x) * 0.04;
      const fade = 1 - (lx - x) / (lx - 150);
      for (let y = Math.round(base - 32 - spread); y <= base - 32 + spread; y++)
        canvas.dither(x, y, mix(canvas.get(x, y), WARM, 0.3), 0.5 * fade);
    }
}

function hills(canvas: Canvas, base: Light) {
  const horizon = 150;
  sky(canvas, base, horizon, 71);
  // Grass: the land takes a green cast, strongest by day and lost at night.
  const bright = (base.sky[3][0] + base.sky[3][1] + base.sky[3][2]) / (3 * 255);
  const light: Light = {
    ...base,
    near: mix(base.near, hex("#3f6b3a"), 0.55 * bright),
    haze: mix(base.haze, hex("#8fb07a"), 0.35 * bright),
  };
  land(canvas, light, ridge(73, 128, 14, 0.7), PIXEL_H, 0.7);
  land(canvas, light, ridge(79, 148, 14, 1), PIXEL_H, 0.48);
  const near = ridge(83, 172, 12, 0.9);
  land(canvas, light, near, PIXEL_H, 0.24);
  // Field rows on the nearest hill.
  near.forEach((top, x) => {
    for (let y = top + 4; y < PIXEL_H; y += 4)
      if ((x + y) % 6 < 3)
        canvas.set(x, y, mix(landAt(light, 0.24), light.rim, 0.12));
  });
  const random = seeded(89);
  // A village on the middle hill: houses with roofs and windows.
  const middle = ridge(79, 148, 14, 1);
  for (let i = 0; i < 9; i++) {
    const x = 120 + i * 13 + Math.floor(random() * 6);
    const ground = middle[x] ?? 148;
    const wall = mix(hex("#d9cdb8"), light.near, 0.45);
    const roof = mix(hex("#a5483f"), light.near, 0.4);
    canvas.rect(x, ground - 6, 8, 7, wall);
    for (let j = 0; j < 4; j++)
      canvas.rect(x - 1 + j, ground - 7 - j, 10 - j * 2, 1, roof);
    canvas.set(
      x + 2,
      ground - 3,
      random() < light.lit + 0.05 ? WARM : mix(wall, light.near, 0.4),
    );
    canvas.set(
      x + 5,
      ground - 3,
      random() < light.lit ? WARM : mix(wall, light.near, 0.4),
    );
  }
  // A windmill on the far hill.
  const mx = 64;
  const ground = ridge(73, 128, 14, 0.7)[mx] ?? 128;
  const mill = landAt(light, 0.55);
  for (let j = 0; j < 16; j++)
    canvas.rect(
      mx - 2 - Math.floor((j * 2) / 16),
      ground - j,
      5 + Math.floor((j * 4) / 16),
      1,
      mill,
    );
  for (let k = 0; k < 4; k++) {
    const angle = (k * Math.PI) / 2 + 0.4;
    for (let r = 1; r < 10; r++)
      canvas.set(
        mx + Math.cos(angle) * r,
        ground - 16 + Math.sin(angle) * r,
        mill,
      );
  }
  // Round trees along the near hill.
  for (let x = 6; x < PIXEL_W; x += 18 + Math.floor(random() * 26)) {
    const top = (near[x] ?? 172) - 9;
    const leaf = mix(light.near, hex("#2f5a3a"), 0.35);
    for (let y = -4; y <= 4; y++)
      for (let i = -4; i <= 4; i++)
        if (i * i + y * y <= 17)
          canvas.set(
            x + i,
            top + y,
            y < -1 && i < 1 ? mix(leaf, light.rim, 0.25) : leaf,
          );
    canvas.rect(x, top + 4, 1, 5, light.near);
  }
}

const PLACES: Record<
  Exclude<Place, "city">,
  (canvas: Canvas, light: Light) => void
> = {
  mountains,
  coast,
  hills,
};

/** A place painted at a time of day, with its size: the City is drawn in depth at a larger size than the rest. */
export function drawPlace(
  place: Place,
  slot: Slot,
): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
  if (place === "city")
    return {
      data: paintCity(KIT_LIGHTS[slot]).data,
      width: CITY_W,
      height: CITY_H,
    };
  const canvas = new Canvas();
  PLACES[place](canvas, LIGHTS[slot]);
  return { data: canvas.data, width: PIXEL_W, height: PIXEL_H };
}
