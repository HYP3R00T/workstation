// Home's open-air places, painted in depth like the City: the ground is a height field in metres, marched column by
// column from the eye outward, so ridges, fields and shores recede, overlap and fade into the air with distance.
// Water mirrors what stands above it. Trees, houses and other props stand on the ground at their own distance and
// shrink with it. Each place is painted at 480×270 for one part of the day.
import {
  grain,
  hex,
  type Light,
  mix,
  Pixels,
  paintSky,
  type RGB,
  surface,
} from "./pixel-kit.ts";

export const LAND_W = 480;
export const LAND_H = 270;

/** A smooth value noise, 0 to 1. */
export function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = grain(xi, yi, seed);
  const b = grain(xi + 1, yi, seed);
  const c = grain(xi, yi + 1, seed);
  const d = grain(xi + 1, yi + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Noise in octaves, 0 to 1. */
export function fbm(x: number, y: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise(x, y, seed + o * 31) * amp;
    total += amp;
    x *= 2.03;
    y *= 2.03;
    amp *= 0.5;
  }
  return sum / total;
}

/** Ridged noise: sharp crests and worn valleys, as weathered mountains have. 0 to 1. */
export function ridged(
  x: number,
  y: number,
  seed: number,
  octaves = 6,
): number {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  let weight = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(noise(x, y, seed + o * 17) * 2 - 1);
    const v = n * n * weight;
    weight = Math.min(1, v * 1.6);
    sum += v * amp;
    total += amp;
    x *= 2.1;
    y *= 2.1;
    amp *= 0.5;
  }
  return sum / total;
}

export const smooth = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

export type Texel = { color: RGB; emit?: number };

/** What the ground is at a place: its material and, optionally, light of its own. */
export type Ground = (x: number, z: number, h: number, slope: number) => Texel;

export class Land {
  readonly px = new Pixels(LAND_W, LAND_H);
  readonly depth = new Float32Array(LAND_W * LAND_H).fill(
    Number.POSITIVE_INFINITY,
  );
  /** How strongly each pixel mirrors what is above it. */
  readonly mirror = new Float32Array(LAND_W * LAND_H);
  readonly light: Light;
  readonly F: number;
  readonly VX: number;
  readonly VY: number;
  readonly eye: number;
  readonly far: number;
  /** The direction the sun or moon lights from. */
  private readonly sun: [number, number, number];
  constructor(
    light: Light,
    camera: { horizon: number; eye: number; far: number; focal?: number },
  ) {
    this.light = light;
    this.F = camera.focal ?? 250;
    this.VX = LAND_W / 2;
    this.VY = camera.horizon;
    this.eye = camera.eye;
    this.far = camera.far;
    const low = light.body.y;
    const s: [number, number, number] = [
      light.sunSide * 0.75,
      0.35 + (1 - Math.min(1, low)) * 0.6,
      0.25,
    ];
    const n = Math.hypot(...s);
    this.sun = [s[0] / n, s[1] / n, s[2] / n];
    paintSky(this.px, light, camera.horizon, 11);
  }

  sx(x: number, z: number): number {
    return this.VX + (x * this.F) / z;
  }
  sy(y: number, z: number): number {
    return this.VY - ((y - this.eye) * this.F) / z;
  }
  /** How far into the air a distance is, 0 to 1. */
  air(z: number): number {
    return Math.min(1, (z / this.far) ** 0.75);
  }
  shade(texel: Texel, z: number, facing: number): RGB {
    const d = this.air(z);
    const lit = surface(this.light, texel.color, d, facing);
    if (texel.emit === undefined || texel.emit <= 0) return lit;
    return mix(
      mix(lit, texel.color, texel.emit),
      this.light.fog,
      d * this.light.haze * 0.8,
    );
  }
  put(x: number, y: number, z: number, color: RGB, mirror = 0): void {
    if (x < 0 || y < 0 || x >= LAND_W || y >= LAND_H) return;
    const at = y * LAND_W + x;
    if (z >= (this.depth[at] ?? 0)) return;
    this.depth[at] = z;
    this.mirror[at] = mirror;
    this.px.set(x, y, color);
  }

  /** The ground out to the far distance, with still water wherever it dips below `water`. */
  terrain(
    height: (x: number, z: number) => number,
    ground: Ground,
    options: { near?: number; water?: number; waterColor?: RGB } = {},
  ): void {
    const near = options.near ?? 2;
    const water = options.water;
    const sea =
      options.waterColor ?? mix(this.light.sky[3], hex("#163049"), 0.55);
    for (let x = 0; x < LAND_W; x++) {
      let floor = LAND_H;
      for (
        let z = near;
        z < this.far && floor > 0;
        z += Math.max(0.04, z * 0.007)
      ) {
        const wx = ((x + 0.5 - this.VX) * z) / this.F;
        let h = height(wx, z);
        const wet = water !== undefined && h < water;
        if (wet) h = water;
        const top = Math.max(0, Math.floor(this.sy(h, z)));
        if (top >= floor) continue;
        let color: RGB;
        let mirror = 0;
        if (wet) {
          const depth = water - height(wx, z);
          const texel = ground(wx, z, -depth, 0);
          color = this.shade(
            { color: mix(texel.color, sea, Math.min(1, depth / 3)) },
            z,
            0.4,
          );
          mirror = Math.min(1, depth * 1.5) * 0.62;
        } else {
          const e = Math.max(0.05, z * 0.004);
          const dx = (height(wx + e, z) - h) / e;
          const dz = (height(wx, z + e) - h) / e;
          const n = Math.hypot(dx, 1, dz);
          const nx = -dx / n;
          const ny = 1 / n;
          const nz = -dz / n;
          const facing = Math.max(
            0,
            nx * this.sun[0] + ny * this.sun[1] - nz * this.sun[2],
          );
          const texel = ground(wx, z, h, 1 - ny);
          color = this.shade(texel, z, facing * 1.1);
          if (texel.emit !== undefined && texel.emit > 0.8)
            this.px.glow(x, top, texel.color, Math.min(10, 600 / z), 0.3);
          // A tall face seen side on, such as a cliff: paint it down its height, not in one colour.
          if (floor - top > 2)
            for (let y = top; y < floor; y++) {
              const hy = this.eye + ((this.VY - y - 0.5) * z) / this.F;
              this.put(
                x,
                y,
                z,
                this.shade(ground(wx, z, hy, 1 - ny), z, facing * 1.1),
              );
            }
        }
        for (let y = top; y < floor; y++) this.put(x, y, z, color, mirror);
        floor = top;
      }
    }
  }

  /** A flat picture standing upright, facing the eye, `x0`–`x1` wide and `y0`–`y1` high in metres at distance `z`. */
  facing(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z: number,
    facing: number,
    texture: (u: number, v: number) => Texel | undefined,
  ): void {
    const left = this.sx(Math.min(x0, x1), z);
    const right = this.sx(Math.max(x0, x1), z);
    const top = this.sy(Math.max(y0, y1), z);
    const bottom = this.sy(Math.min(y0, y1), z);
    for (let y = Math.floor(top); y < Math.ceil(bottom); y++)
      for (let x = Math.floor(left); x < Math.ceil(right); x++) {
        const u = (x + 0.5 - left) / Math.max(1, right - left);
        const v = (y + 0.5 - top) / Math.max(1, bottom - top);
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const texel = texture(u, v);
        if (texel !== undefined)
          this.put(x, y, z, this.shade(texel, z, facing));
      }
  }

  /** A line in the world, drawn at its own depth. */
  line3(
    a: [number, number, number],
    b: [number, number, number],
    color: RGB,
  ): void {
    const ax = this.sx(a[0], a[2]);
    const ay = this.sy(a[1], a[2]);
    const bx = this.sx(b[0], b[2]);
    const by = this.sy(b[1], b[2]);
    const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))) + 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const z = a[2] + (b[2] - a[2]) * t;
      this.put(
        Math.round(ax + (bx - ax) * t),
        Math.round(ay + (by - ay) * t),
        z,
        mix(color, this.light.fog, this.air(z) * this.light.haze),
      );
    }
  }

  /** A glow at a point in the world. */
  glow3(
    x: number,
    y: number,
    z: number,
    color: RGB,
    radius: number,
    strength: number,
  ): void {
    this.px.glow(this.sx(x, z), this.sy(y, z), color, radius, strength);
  }

  /** Marks on open water, such as wave crests and foam: `amount` gives how much white at a place on the surface. */
  waves(level: number, amount: (x: number, z: number) => number): void {
    for (let y = Math.ceil(this.VY) + 1; y < LAND_H; y++) {
      const z = ((this.eye - level) * this.F) / (y + 0.5 - this.VY);
      for (let x = 0; x < LAND_W; x++) {
        const at = y * LAND_W + x;
        if ((this.mirror[at] ?? 0) <= 0) continue;
        const wx = ((x + 0.5 - this.VX) * z) / this.F;
        const foam = amount(wx, z);
        if (foam <= 0) continue;
        const white = mix(
          hex("#f4f6f2"),
          this.light.fog,
          this.air(z) * this.light.haze,
        );
        this.px.set(
          x,
          y,
          mix(
            this.px.get(x, y),
            this.shade({ color: white }, z, 0.7),
            Math.min(1, foam),
          ),
        );
        this.mirror[at] = (this.mirror[at] ?? 0) * (1 - Math.min(1, foam));
      }
    }
  }

  /** The glows, then water mirroring what is above it, broken by small ripples. */
  finish(): Pixels {
    this.px.bloom();
    const copy = new Uint8ClampedArray(this.px.data);
    const sample = (x: number, y: number): RGB => {
      const cx = Math.min(LAND_W - 1, Math.max(0, x));
      const cy = Math.min(LAND_H - 1, Math.max(0, y));
      const i = (cy * LAND_W + cx) * 4;
      return [copy[i] ?? 0, copy[i + 1] ?? 0, copy[i + 2] ?? 0];
    };
    for (let y = Math.ceil(this.VY); y < LAND_H; y++)
      for (let x = 0; x < LAND_W; x++) {
        const strength = this.mirror[y * LAND_W + x] ?? 0;
        if (strength <= 0) continue;
        const below = y - this.VY;
        const ripple = Math.round(
          Math.sin(y * 1.7 + noise(x / 14, y / 3, 5) * 6) * (0.5 + below / 40),
        );
        const src = sample(x + ripple, Math.round(2 * this.VY - y));
        this.px.set(x, y, mix(this.px.get(x, y), src, strength));
      }
    return this.px;
  }
}

/** A conifer: tiers of drooping branches, lit on the sun's side. */
export function pine(
  land: Land,
  x: number,
  z: number,
  base: number,
  height: number,
  seed: number,
): void {
  const w = height * 0.42;
  const tiers = 4 + Math.floor(grain(seed, 1, 3) * 3);
  const dark = hex("#1e3a2c");
  const lit = hex("#3e6a3e");
  land.facing(x - w / 2, x + w / 2, base, base + height, z, 0.5, (u, v) => {
    if (v > 0.9)
      return Math.abs(u - 0.5) < 0.06 ? { color: hex("#3a2a1e") } : undefined;
    const tier = (v * tiers) % 1;
    const spread = (0.12 + v * 0.38) * (0.65 + tier * 0.35);
    const ragged = grain(Math.floor(u * 24), Math.floor(v * 30), seed) * 0.06;
    if (Math.abs(u - 0.5) > spread - ragged) return undefined;
    const side = (u - 0.5) * land.light.sunSide;
    return {
      color:
        side > 0.05 ? lit : tier > 0.75 ? mix(dark, hex("#000000"), 0.2) : dark,
    };
  });
}

/** A broadleaf tree: a round, lumpy crown on a short trunk. */
export function broadleaf(
  land: Land,
  x: number,
  z: number,
  base: number,
  height: number,
  seed: number,
  tint = hex("#3f6b34"),
): void {
  const w = height * 0.8;
  land.facing(x - w / 2, x + w / 2, base, base + height, z, 0.5, (u, v) => {
    if (v > 0.62)
      return Math.abs(u - 0.5) < 0.07 ? { color: hex("#4a3424") } : undefined;
    const cx = u - 0.5;
    const cy = (v - 0.34) / 0.68;
    const lump = noise(u * 6, v * 6, seed) * 0.16;
    if (Math.hypot(cx, cy) > 0.5 - lump) return undefined;
    const lightSide = cx * land.light.sunSide - cy * 0.6;
    const leaf = grain(Math.floor(u * 20), Math.floor(v * 20), seed) > 0.75;
    return {
      color:
        lightSide > 0.12
          ? mix(tint, hex("#b8d070"), 0.35)
          : lightSide < -0.15
            ? mix(tint, hex("#0e1e10"), 0.45)
            : leaf
              ? mix(tint, hex("#ffffff"), 0.08)
              : tint,
    };
  });
}

/** A house: a gabled front and a darker side, a door, windows lit in the evening. */
export function house(
  land: Land,
  x: number,
  z: number,
  base: number,
  options: {
    w: number;
    h: number;
    wall: RGB;
    roof: RGB;
    seed: number;
    chimney?: boolean;
  },
): void {
  const { w, h, wall, roof, seed } = options;
  const roofH = w * 0.45;
  const lamps = land.light.lamps;
  land.facing(x - w / 2, x + w / 2, base, base + h + roofH, z, 0.6, (u, v) => {
    const y = (1 - v) * (h + roofH);
    const side = u > 0.62;
    if (y > h) {
      // The roof: its ridge runs back, so the front shows a gable on the left and roof slope on the right.
      const gable = !side && y - h < (0.31 - Math.abs(u - 0.31)) * w * 1.4;
      const slope = side && y - h < roofH * (1 - (u - 0.62) * 0.4) && y - h > 0;
      if (gable) return { color: mix(wall, hex("#ffffff"), 0.08) };
      if (slope || (u > 0.58 && u < 0.64 && y - h < roofH)) {
        const tile = Math.floor(y * 3) % 2 === 0;
        return { color: tile ? roof : mix(roof, hex("#000000"), 0.2) };
      }
      if (
        options.chimney === true &&
        u > 0.78 &&
        u < 0.86 &&
        y - h < roofH * 1.25
      )
        return { color: hex("#6a4a3a") };
      return undefined;
    }
    const color = side ? mix(wall, hex("#000000"), 0.28) : wall;
    // A door and windows on the front, one window on the side.
    const fu = u / 0.62;
    const door = !side && fu > 0.4 && fu < 0.6 && y < h * 0.62;
    if (door) return { color: hex("#4a2e22") };
    const win =
      (!side &&
        (Math.abs(fu - 0.18) < 0.09 || Math.abs(fu - 0.82) < 0.09) &&
        y > h * 0.35 &&
        y < h * 0.75) ||
      (side && Math.abs(u - 0.81) < 0.06 && y > h * 0.35 && y < h * 0.75);
    if (win) {
      const on = grain(Math.floor(u * 3), seed, 9) < lamps * 0.9;
      return on
        ? { color: hex("#ffd27a"), emit: 1 }
        : { color: mix(hex("#1e2430"), land.light.sky[2], 0.2) };
    }
    return { color };
  });
  if (lamps > 0.3)
    land.glow3(
      x - w * 0.2,
      base + h * 0.55,
      z,
      hex("#ffd27a"),
      Math.min(12, 300 / z),
      0.35 * lamps,
    );
}
