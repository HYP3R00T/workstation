// The small toolkit Home's pixel-art places are painted with: a pixel buffer with blending, light added on top,
// ordered dithering and a texture noise, plus the light of each part of the day. A place paints back to front, each
// layer at a depth that sets how much of the air between it and the eye it sits behind.

export type RGB = readonly [number, number, number];

export const hex = (value: string): RGB => [
  Number.parseInt(value.slice(1, 3), 16),
  Number.parseInt(value.slice(3, 5), 16),
  Number.parseInt(value.slice(5, 7), 16),
];

export const mix = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

/** `a` lit by `b`: each channel multiplied. */
export const tint = (a: RGB, b: RGB): RGB => [
  Math.round((a[0] * b[0]) / 255),
  Math.round((a[1] * b[1]) / 255),
  Math.round((a[2] * b[2]) / 255),
];

export const add = (a: RGB, b: RGB, t: number): RGB => [
  Math.min(255, Math.round(a[0] + b[0] * t)),
  Math.min(255, Math.round(a[1] + b[1] * t)),
  Math.min(255, Math.round(a[2] + b[2] * t)),
];

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (value) => (value + 0.5) / 16,
);

/** The ordered-dither threshold at a pixel, 0 to 1. */
export const bayer = (x: number, y: number): number =>
  BAYER[(y & 3) * 4 + (x & 3)] ?? 0.5;

/** A fixed hash of a pixel, 0 to 1: grain for walls, brick and asphalt. */
export function grain(x: number, y: number, seed = 0): number {
  let h = Math.imul(
    x * 374761393 + y * 668265263 + seed * 2147483647,
    1274126177,
  );
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A small fixed random source. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** A light that glows after everything is painted: a point that blooms around itself. */
type Glow = {
  x: number;
  y: number;
  color: RGB;
  radius: number;
  strength: number;
};

export class Pixels {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  private readonly glows: Glow[] = [];
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
  }
  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }
  get(x: number, y: number): RGB {
    const px = Math.min(this.width - 1, Math.max(0, Math.round(x)));
    const py = Math.min(this.height - 1, Math.max(0, Math.round(y)));
    const at = (py * this.width + px) * 4;
    return [this.data[at] ?? 0, this.data[at + 1] ?? 0, this.data[at + 2] ?? 0];
  }
  set(x: number, y: number, color: RGB): void {
    const px = Math.round(x);
    const py = Math.round(y);
    if (!this.inside(px, py)) return;
    const at = (py * this.width + px) * 4;
    this.data[at] = color[0];
    this.data[at + 1] = color[1];
    this.data[at + 2] = color[2];
    this.data[at + 3] = 255;
  }
  /** `color` over the pixel at `amount`, 0 to 1. */
  blend(x: number, y: number, color: RGB, amount: number): void {
    if (amount <= 0) return;
    this.set(x, y, mix(this.get(x, y), color, Math.min(1, amount)));
  }
  /** `color` kept or not by the dither pattern, so `amount` reads as coverage. */
  dither(x: number, y: number, color: RGB, amount: number): void {
    if (amount > bayer(Math.round(x), Math.round(y))) this.set(x, y, color);
  }
  /** Light added to the pixel. */
  light(x: number, y: number, color: RGB, amount: number): void {
    if (amount <= 0) return;
    this.set(x, y, add(this.get(x, y), color, amount));
  }
  rect(x: number, y: number, w: number, h: number, color: RGB): void {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.set(x + i, y + j, color);
  }
  /** A rectangle painted pixel by pixel by `paint`, given each pixel's place inside it. */
  paint(
    x: number,
    y: number,
    w: number,
    h: number,
    paint: (i: number, j: number, x: number, y: number) => RGB | undefined,
  ): void {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const color = paint(i, j, x + i, y + j);
        if (color !== undefined) this.set(x + i, y + j, color);
      }
  }
  /** A one-pixel line. */
  line(x0: number, y0: number, x1: number, y1: number, color: RGB): void {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let s = 0; s <= steps; s++)
      this.set(
        x0 + ((x1 - x0) * s) / steps,
        y0 + ((y1 - y0) * s) / steps,
        color,
      );
  }
  /** A wire hung between two points, sagging in the middle. */
  wire(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    sag: number,
    color: RGB,
  ): void {
    const steps = Math.max(1, Math.abs(x1 - x0));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      this.set(
        x0 + (x1 - x0) * t,
        y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag,
        color,
      );
    }
  }
  /** A light that blooms once the scene is painted. */
  glow(
    x: number,
    y: number,
    color: RGB,
    radius: number,
    strength: number,
  ): void {
    if (strength > 0) this.glows.push({ x, y, color, radius, strength });
  }
  /** Each glow added as dithered light falling off from its centre. */
  bloom(): void {
    for (const glow of this.glows) {
      const r = Math.ceil(glow.radius);
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) {
          const d = Math.hypot(i, j) / glow.radius;
          if (d > 1) continue;
          const fall = (1 - d) ** 2 * glow.strength;
          const x = Math.round(glow.x + i);
          const y = Math.round(glow.y + j);
          if (fall > bayer(x, y) * 0.6)
            this.light(x, y, glow.color, fall * 0.55);
        }
    }
    this.glows.length = 0;
  }
}

export type Slot =
  | "dawn"
  | "morning"
  | "midday"
  | "afternoon"
  | "golden"
  | "dusk"
  | "evening"
  | "night";

/** How one part of the day lights a place. */
export type Light = {
  /** The sky from the top down to the horizon. */
  sky: [RGB, RGB, RGB, RGB];
  /** The air: what far things fade into. */
  fog: RGB;
  /** How much air lies between layers, 0 to 1. */
  haze: number;
  /** The light that falls everywhere, multiplied into every surface. */
  ambient: RGB;
  /** Direct light on faces turned to it, and where it comes from: -1 the left, 1 the right. */
  sun: RGB;
  sunStrength: number;
  sunSide: -1 | 1;
  /** The sun or moon in the sky, as a share of width and of the horizon's height. */
  body: { x: number; y: number; moon: boolean; color: RGB; halo: RGB };
  stars: number;
  /** Windows, signs and lamps: 0 off, 1 all on. */
  lamps: number;
  clouds: { color: RGB; lit: RGB; amount: number };
};

export const LIGHTS: Record<Slot, Light> = {
  dawn: {
    sky: [hex("#2b2f5f"), hex("#6b5a90"), hex("#d98a94"), hex("#f7c79c")],
    fog: hex("#c79bad"),
    haze: 0.55,
    ambient: hex("#7a6e92"),
    sun: hex("#ffb38a"),
    sunStrength: 0.45,
    sunSide: -1,
    body: {
      x: 0.16,
      y: 0.8,
      moon: false,
      color: hex("#ffe0b4"),
      halo: hex("#ffb08a"),
    },
    stars: 0.25,
    lamps: 0.55,
    clouds: { color: hex("#8d6f9c"), lit: hex("#ffc0a4"), amount: 0.6 },
  },
  morning: {
    sky: [hex("#4a8bd6"), hex("#78ace4"), hex("#b8d4ee"), hex("#eee2d0")],
    fog: hex("#c6d6e6"),
    haze: 0.5,
    ambient: hex("#b4bccb"),
    sun: hex("#fff0cf"),
    sunStrength: 0.5,
    sunSide: -1,
    body: {
      x: 0.24,
      y: 0.42,
      moon: false,
      color: hex("#fff7dc"),
      halo: hex("#fff0c8"),
    },
    stars: 0,
    lamps: 0.06,
    clouds: { color: hex("#d5e0ec"), lit: hex("#ffffff"), amount: 0.45 },
  },
  midday: {
    sky: [hex("#2d6fca"), hex("#4b8fde"), hex("#8ab9e8"), hex("#cfe3f5")],
    fog: hex("#bcd0e5"),
    haze: 0.42,
    ambient: hex("#c8cfdb"),
    sun: hex("#fffdf2"),
    sunStrength: 0.4,
    sunSide: 1,
    body: {
      x: 0.56,
      y: 0.12,
      moon: false,
      color: hex("#fffbea"),
      halo: hex("#eaf4ff"),
    },
    stars: 0,
    lamps: 0,
    clouds: { color: hex("#e2eaf4"), lit: hex("#ffffff"), amount: 0.35 },
  },
  afternoon: {
    sky: [hex("#3874c6"), hex("#5b94d6"), hex("#9fc2e5"), hex("#e8dcc8")],
    fog: hex("#c9cfd8"),
    haze: 0.46,
    ambient: hex("#bfc2cb"),
    sun: hex("#ffe5bd"),
    sunStrength: 0.55,
    sunSide: 1,
    body: {
      x: 0.74,
      y: 0.34,
      moon: false,
      color: hex("#fff2cc"),
      halo: hex("#ffe4b8"),
    },
    stars: 0,
    lamps: 0.03,
    clouds: { color: hex("#dbe2ea"), lit: hex("#fff8ea"), amount: 0.4 },
  },
  golden: {
    sky: [hex("#46599f"), hex("#9b7fb0"), hex("#f2a576"), hex("#ffd38c")],
    fog: hex("#e2a586"),
    haze: 0.6,
    ambient: hex("#9a7c86"),
    sun: hex("#ffb466"),
    sunStrength: 0.85,
    sunSide: 1,
    body: {
      x: 0.8,
      y: 0.72,
      moon: false,
      color: hex("#ffe1a0"),
      halo: hex("#ffb066"),
    },
    stars: 0,
    lamps: 0.25,
    clouds: { color: hex("#b88aa0"), lit: hex("#ffcb8e"), amount: 0.55 },
  },
  dusk: {
    sky: [hex("#1b1c49"), hex("#4b3472"), hex("#b3507b"), hex("#f28c5e")],
    fog: hex("#8e5479"),
    haze: 0.6,
    ambient: hex("#5c4b74"),
    sun: hex("#ff8b62"),
    sunStrength: 0.45,
    sunSide: 1,
    body: {
      x: 0.86,
      y: 0.9,
      moon: false,
      color: hex("#ffb27c"),
      halo: hex("#f2785e"),
    },
    stars: 0.3,
    lamps: 0.75,
    clouds: { color: hex("#5b3b68"), lit: hex("#f2926e"), amount: 0.6 },
  },
  evening: {
    sky: [hex("#0b0e2b"), hex("#172052"), hex("#2d3a7a"), hex("#5a4f8c")],
    fog: hex("#343c74"),
    haze: 0.55,
    ambient: hex("#3c4378"),
    sun: hex("#8a95d6"),
    sunStrength: 0.12,
    sunSide: -1,
    body: {
      x: 0.22,
      y: 0.3,
      moon: true,
      color: hex("#f2eee0"),
      halo: hex("#7d87c4"),
    },
    stars: 0.7,
    lamps: 1,
    clouds: { color: hex("#232a5a"), lit: hex("#46508e"), amount: 0.45 },
  },
  night: {
    sky: [hex("#04050f"), hex("#090c25"), hex("#121a40"), hex("#202b5c")],
    fog: hex("#1d2552"),
    haze: 0.5,
    ambient: hex("#262c52"),
    sun: hex("#6b77b8"),
    sunStrength: 0.1,
    sunSide: 1,
    body: {
      x: 0.7,
      y: 0.22,
      moon: true,
      color: hex("#f6f2e4"),
      halo: hex("#5868a8"),
    },
    stars: 1,
    lamps: 0.85,
    clouds: { color: hex("#141a3c"), lit: hex("#2c3568"), amount: 0.4 },
  },
};

/** The sky down to `horizon` in dithered bands, with the sun or moon, stars and long low clouds. */
export function paintSky(
  px: Pixels,
  light: Light,
  horizon: number,
  seed: number,
): void {
  const stops = light.sky;
  for (let y = 0; y < px.height; y++) {
    const t = Math.min(1, y / horizon) * (stops.length - 1);
    const fine = t * 7;
    const band = Math.floor(fine);
    const at = (n: number) => {
      const s = Math.min(stops.length - 1, n / 7);
      const i = Math.min(stops.length - 2, Math.floor(s));
      return mix(stops[i] as RGB, stops[i + 1] as RGB, s - i);
    };
    const upper = at(band);
    const lower = at(band + 1);
    for (let x = 0; x < px.width; x++)
      px.set(x, y, fine - band > bayer(x, y) ? lower : upper);
  }
  const random = seeded(seed);
  for (let i = 0; i < Math.round(light.stars * px.width * 0.7); i++) {
    const x = Math.floor(random() * px.width);
    const y = Math.floor(random() * horizon * 0.8);
    const bright = random();
    px.blend(x, y, hex("#fffdf0"), (0.3 + bright * 0.7) * light.stars);
    if (bright > 0.985 && light.stars > 0.6)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        px.blend(x + dx, y + dy, hex("#dfe4ff"), 0.4);
  }
  const body = light.body;
  const bx = Math.round(body.x * px.width);
  const by = Math.round(body.y * horizon);
  const r = body.moon ? 6 : 9;
  for (let j = -r * 6; j <= r * 6; j++)
    for (let i = -r * 6; i <= r * 6; i++) {
      const d = Math.hypot(i, j);
      if (d <= r) continue;
      const fall = 1 - (d - r) / (r * 5);
      if (fall > 0)
        px.dither(
          bx + i,
          by + j,
          mix(px.get(bx + i, by + j), body.halo, 0.35 + fall * 0.3),
          fall * fall * 1.2,
        );
    }
  for (let j = -r; j <= r; j++)
    for (let i = -r; i <= r; i++) {
      const d = Math.hypot(i, j);
      if (d > r) continue;
      if (body.moon) {
        const shadow = Math.hypot(i - r * 0.5, j + r * 0.25) < r * 0.82;
        if (!shadow)
          px.set(
            bx + i,
            by + j,
            d > r - 1 ? mix(body.color, body.halo, 0.4) : body.color,
          );
        // Faint marks on the lit part.
        if (!shadow && grain(i + 40, j + 40) > 0.86)
          px.blend(bx + i, by + j, body.halo, 0.25);
      } else
        px.set(
          bx + i,
          by + j,
          d > r - 1 ? mix(body.color, body.halo, 0.5) : body.color,
        );
    }
  // Long low clouds: soft bands, lit on the side toward the sun.
  for (let c = 0; c < 6; c++) {
    const cx = random() * px.width;
    const cy = horizon * (0.15 + random() * 0.55);
    const length = 50 + random() * 110;
    const thick = 3 + random() * 6;
    for (let i = -length / 2; i < length / 2; i++) {
      const edge = 1 - Math.abs(i) / (length / 2);
      const h =
        thick * Math.sqrt(edge) * (0.7 + grain(Math.round(cx + i), c, 3) * 0.5);
      for (let j = -h; j < h * 0.6; j++) {
        const x = Math.round(cx + i);
        const y = Math.round(cy + j);
        const top = j < -h + 1.5;
        const amount = light.clouds.amount * (0.6 + edge * 0.6);
        px.dither(
          x,
          y,
          top
            ? light.clouds.lit
            : mix(light.clouds.color, light.clouds.lit, (j + h) / (h * 3)),
          amount,
        );
      }
    }
  }
}

/** A surface's colour at a depth (0 near, 1 far): lit by the ambient and, on faces toward it, the sun; then the air. */
export function surface(
  light: Light,
  material: RGB,
  depth: number,
  facing = 0,
): RGB {
  const lit = add(
    tint(material, light.ambient),
    tint(material, light.sun),
    facing * light.sunStrength,
  );
  return mix(lit, light.fog, Math.min(1, depth * light.haze * 1.35));
}
