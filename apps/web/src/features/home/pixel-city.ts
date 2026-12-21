// The City: a street in an old harbour district, seen from the pavement as it runs away from you. Every surface is
// placed in a small 3D world and projected, so depth runs through the whole picture: the facades on both sides
// converge on the far end, the road and its puddles recede, lamps, signs and cars shrink with distance, an elevated
// railway crosses the street further down, and the air thickens with distance. Painted at 480×270.
import {
  add,
  bayer,
  grain,
  hex,
  type Light,
  mix,
  Pixels,
  paintSky,
  type RGB,
  seeded,
  surface,
} from "./pixel-kit.ts";

export const CITY_W = 480;
export const CITY_H = 270;

/** The camera: focal length in pixels, the vanishing point, and eye height in metres. */
const F = 250;
const VX = 236;
const VY = 146;
const EYE = 1.7;
/** Half the street: the road to the kerb, then pavement to the facades. */
const KERB = 5.5;
const FACADE = 8.5;
const FAR = 240;

const sx = (x: number, z: number) => VX + (x * F) / z;
const sy = (y: number, z: number) => VY - ((y - EYE) * F) / z;

const WARM = hex("#ffcf7a");
const STONE = hex("#c2b298");

type Material = "brick" | "red" | "render" | "stone";
type Block = {
  z0: number;
  z1: number;
  h: number;
  material: Material;
  /** The colour of the shop sign band. */
  accent: RGB;
  fireEscape: boolean;
  balconies: boolean;
  seed: number;
};

const BASES: Record<Material, RGB> = {
  brick: hex("#9a5a46"),
  red: hex("#874034"),
  render: hex("#b9ad98"),
  stone: hex("#a49c8e"),
};
const ACCENTS = [
  hex("#2f6b4f"),
  hex("#8a2f2f"),
  hex("#2f4a7a"),
  hex("#7a5a2a"),
  hex("#4a2f5a"),
];

function blocks(seed: number): Block[] {
  const random = seeded(seed);
  const list: Block[] = [];
  const kinds: Material[] = ["brick", "red", "render", "stone"];
  for (let z = 3; z < FAR; ) {
    const length = 9 + random() * 16;
    list.push({
      z0: z,
      z1: z + length,
      h: 11 + Math.floor(random() * 6) * 3.4,
      material: kinds[Math.floor(random() * kinds.length)] as Material,
      accent: ACCENTS[Math.floor(random() * ACCENTS.length)] as RGB,
      fireEscape: random() > 0.55,
      balconies: random() > 0.6,
      seed: Math.floor(random() * 1e6),
    });
    z += length;
  }
  return list;
}

const LEFT = blocks(7);
const RIGHT = blocks(23);
// The near corner on each side, set by hand: a tall brick hotel on the left, a low diner on the right.
Object.assign(LEFT[0] as Block, {
  z1: 16,
  h: 27.2,
  material: "brick",
  fireEscape: true,
  balconies: false,
});
Object.assign(LEFT[1] as Block, { z0: 16 });
Object.assign(RIGHT[0] as Block, {
  z1: 12,
  h: 7.4,
  material: "render",
  accent: hex("#2a5a7a"),
  fireEscape: false,
  balconies: false,
});
Object.assign(RIGHT[1] as Block, { z0: 12, h: 23.8, balconies: true });

const blockAt = (list: Block[], z: number) =>
  list.find((block) => z >= block.z0 && z < block.z1);

/** A smooth noise for puddles and stains. */
function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = grain(xi, yi, seed);
  const b = grain(xi + 1, yi, seed);
  const c = grain(xi, yi + 1, seed);
  const d = grain(xi + 1, yi + 1, seed);
  return (
    a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy)
  );
}

type Texel = { color: RGB; emit?: number };

/** A facade at a place on it: `u` metres along the street, `y` metres up. `pixel` is how many metres one pixel covers. */
function facade(
  block: Block,
  u: number,
  y: number,
  pixel: number,
  light: Light,
): Texel {
  const base = BASES[block.material];
  const top = block.h;
  const fine = pixel < 0.14;
  // Cornice: a stone ledge with brackets under it.
  if (y > top - 0.6)
    return { color: y > top - 0.15 ? mix(STONE, hex("#ffffff"), 0.15) : STONE };
  if (y > top - 0.9)
    return {
      color: fine && u % 0.8 < 0.3 ? STONE : mix(base, hex("#000000"), 0.35),
    };
  // The ground floor: shop windows under a sign band, doors between.
  if (y < 3.6) {
    const bay = Math.floor(u / 4.5);
    const at = u - bay * 4.5;
    if (y > 2.9)
      return { color: mix(block.accent, hex("#ffffff"), y > 3.45 ? 0.2 : 0) };
    if (at < 0.35 || at > 4.15)
      return { color: mix(base, hex("#000000"), 0.2) };
    const door = bay % 3 === 1;
    if (door && at > 1.6 && at < 2.9)
      return { color: y > 2.3 ? hex("#2a2420") : hex("#3a2a22") };
    if (y < 0.5) return { color: mix(base, hex("#000000"), 0.3) };
    const open = grain(bay, block.seed, 5) > 0.25;
    const glass = at < 0.5 || at > 4.0 || y > 2.75 || y < 0.6;
    if (glass) return { color: hex("#26221e") };
    if (open) {
      // Mullions and a transom, shelves of goods inside, a reflection of the street across the glass by day.
      const mullion = (at - 0.5) % 1.17 < 0.07 || Math.abs(y - 2.3) < 0.05;
      if (mullion) return { color: hex("#2a2420") };
      const shelf = Math.abs(((y - 0.6) % 0.55) - 0.5) < 0.05 && y < 2.2;
      const goods =
        y < 2.2 &&
        (y - 0.6) % 0.55 < 0.38 &&
        grain(Math.floor(at / 0.18), Math.floor((y - 0.6) / 0.55), block.seed) >
          0.45;
      const inside = shelf
        ? hex("#5a3a2a")
        : goods
          ? mix(
              ACCENTS[
                Math.floor(grain(Math.floor(at / 0.18), 1, block.seed) * 5)
              ] as RGB,
              hex("#ffe2a8"),
              0.35,
            )
          : mix(hex("#ffe2a8"), hex("#e08a4a"), (y - 0.6) / 2.4);
      const day = 1 - light.lamps;
      const glare = (at * 0.6 - y * 0.4 + 10) % 1.6 < 0.35 ? 0.35 : 0;
      return {
        color: mix(
          inside,
          mix(hex("#2a3040"), light.sky[2], glare + 0.2),
          day * 0.55,
        ),
        emit: 0.25 + light.lamps * 0.75,
      };
    }
    return {
      color: mix(
        hex("#1e2430"),
        light.fog,
        0.25 + ((u * 0.7 + y) % 1.4 < 0.2 ? 0.3 : 0),
      ),
    };
  }
  // Upper floors.
  const floorH = 3.4;
  const floor = Math.floor((y - 3.6) / floorH);
  const fy = y - 3.6 - floor * floorH;
  const bay = Math.floor(u / 2.8);
  const at = u - bay * 2.8;
  const wx0 = 0.75;
  const wx1 = 2.05;
  const wy0 = 0.95;
  const wy1 = 2.75;
  let color: RGB;
  if (block.material === "brick" || block.material === "red") {
    const course = Math.floor(y / 0.22);
    const shift = (course % 2) * 0.3;
    const joint = fine && (y % 0.22 < 0.05 || (u + shift) % 0.6 < 0.06);
    const shade = grain(Math.floor((u + shift) / 0.6), course, block.seed);
    color = joint
      ? mix(base, STONE, 0.4)
      : mix(base, hex("#4a2a22"), shade * (fine ? 0.35 : 0.12));
  } else {
    const stain =
      noise(u * 0.4, y * 0.15, block.seed) * 0.25 +
      (fine
        ? grain(Math.round(u / pixel), Math.round(y / pixel), 3) * 0.06
        : 0);
    color = mix(base, hex("#4a4640"), stain);
    if (block.material === "stone" && fine && fy < 0.12)
      color = mix(base, hex("#ffffff"), 0.12);
  }
  // A string course every floor.
  if (fy < 0.18) color = mix(color, STONE, 0.5);
  const inWindow = at > wx0 && at < wx1 && fy > wy0 && fy < wy1;
  // Rain streaks under the sills.
  if (!inWindow && at > wx0 && at < wx1 && fy < wy0 && fy > 0.2)
    color = mix(color, hex("#3a3430"), 0.18);
  if (at > wx0 - 0.1 && at < wx1 + 0.1 && fy > wy0 - 0.18 && fy < wy0)
    color = mix(STONE, hex("#ffffff"), 0.1);
  // An air conditioner under some windows.
  const hash = grain(bay, floor, block.seed);
  if (hash > 0.82 && at > 1.0 && at < 1.8 && fy > wy0 - 0.75 && fy < wy0 - 0.2)
    return {
      color:
        fine && Math.floor(at / 0.12) % 2 === 0
          ? hex("#6a6a64")
          : hex("#a8a8a0"),
    };
  if (inWindow) {
    const frame =
      at < wx0 + 0.08 ||
      at > wx1 - 0.08 ||
      fy > wy1 - 0.08 ||
      Math.abs(at - (wx0 + wx1) / 2) < 0.04;
    if (frame) return { color: hex("#2a2622") };
    const lit = grain(bay * 7 + floor, block.seed, 17) < light.lamps * 0.6;
    if (lit) {
      const tv = grain(bay, floor * 3, block.seed) < 0.1;
      const curtain =
        hash > 0.6 && (at < wx0 + 0.3 || at > wx1 - 0.3)
          ? hex("#a0503c")
          : undefined;
      return {
        color:
          curtain ??
          mix(tv ? hex("#9ac8ff") : WARM, hex("#ff9a4a"), (fy - wy0) / 3),
        emit: 1,
      };
    }
    const glint = (at - fy + 10) % 0.9 < 0.12;
    return { color: mix(hex("#1c2230"), light.sky[2], glint ? 0.45 : 0.18) };
  }
  // Balconies: a slab and railings in front of alternate windows.
  if (block.balconies && (bay + floor) % 2 === 0 && at > 0.4 && at < 2.4) {
    if (fy > wy0 - 0.2 && fy < wy0) return { color: hex("#cfc8b8") };
    if (fy > wy0 && fy < wy0 + 1.0) {
      if (fy > wy0 + 0.9) return { color: hex("#3a3d42") };
      if (fine && at % 0.25 < 0.06) return { color: hex("#3a3d42") };
      if (hash > 0.45 && at > 1.9) return { color: hex("#4f8a3a") };
    }
  }
  // A fire escape: landings with railings and ladders zigzagging down, over the middle bays.
  if (block.fireEscape && bay % 3 === 1) {
    const rail = hex("#24262a");
    if (fy > 0.25 && fy < 0.4) return { color: rail };
    if (fy > 0.4 && fy < 1.3 && fine && at % 0.3 < 0.07) return { color: rail };
    if (fy > 1.2 && fy < 1.3) return { color: rail };
    const t = floor % 2 === 0 ? at / 2.8 : 1 - at / 2.8;
    if (Math.abs(fy - (0.4 + t * 3.0)) < 0.12) return { color: rail };
  }
  return { color };
}

const GLYPHS: Record<string, string[]> = {
  H: ["1.1", "1.1", "111", "1.1", "1.1"],
  O: ["111", "1.1", "1.1", "1.1", "111"],
  T: ["111", ".1.", ".1.", ".1.", ".1."],
  E: ["111", "1..", "11.", "1..", "111"],
  L: ["1..", "1..", "1..", "1..", "111"],
  D: ["11.", "1.1", "1.1", "1.1", "11."],
  I: ["111", ".1.", ".1.", ".1.", "111"],
  N: ["1.1", "111", "111", "1.1", "1.1"],
  R: ["11.", "1.1", "11.", "1.1", "1.1"],
  B: ["11.", "1.1", "11.", "1.1", "11."],
  A: ["111", "1.1", "111", "1.1", "1.1"],
  C: ["111", "1..", "1..", "1..", "111"],
  F: ["111", "1..", "11.", "1..", "1.."],
};

/** Whether a vertical sign's text has a lit tube at a place on it, `u` and `v` from 0 to 1. */
function signText(text: string, u: number, v: number): boolean {
  const cell = v * text.length;
  const k = Math.floor(cell);
  const glyph = GLYPHS[text[k] ?? ""];
  if (glyph === undefined) return false;
  const gx = Math.floor((u - 0.2) / 0.2);
  const gy = Math.floor((cell - k - 0.1) / 0.16);
  return gx >= 0 && gx < 3 && gy >= 0 && gy < 5 && glyph[gy]?.[gx] === "1";
}

class Scene {
  readonly px = new Pixels(CITY_W, CITY_H);
  readonly depth = new Float32Array(CITY_W * CITY_H).fill(
    Number.POSITIVE_INFINITY,
  );
  /** How wet each pixel of road is, 0 to 1. */
  readonly wet = new Float32Array(CITY_W * CITY_H);
  readonly light: Light;
  constructor(light: Light) {
    this.light = light;
  }

  shade(texel: Texel, z: number, facing: number): RGB {
    const d = Math.min(1, z / 150);
    if (texel.emit !== undefined && texel.emit > 0) {
      const lit = mix(
        surface(this.light, texel.color, d, facing),
        texel.color,
        texel.emit,
      );
      return mix(lit, this.light.fog, d * this.light.haze * 0.9);
    }
    return surface(this.light, texel.color, d, facing);
  }

  put(x: number, y: number, z: number, color: RGB): void {
    if (x < 0 || y < 0 || x >= CITY_W || y >= CITY_H) return;
    const at = y * CITY_W + x;
    if (z >= (this.depth[at] ?? 0)) return;
    this.depth[at] = z;
    this.px.set(x, y, color);
  }

  /** A rectangle facing the camera at depth `z`, painted by `texture` given its place in it from 0 to 1. */
  facing(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z: number,
    facing: number,
    texture: (u: number, v: number) => Texel | undefined,
  ): void {
    const left = sx(Math.min(x0, x1), z);
    const right = sx(Math.max(x0, x1), z);
    const top = sy(Math.max(y0, y1), z);
    const bottom = sy(Math.min(y0, y1), z);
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

  /** A post from the ground to `height` at a place on the street. */
  post(x: number, z: number, height: number, thick: number, color: RGB): void {
    const w = Math.max(1, Math.round((thick * F) / z));
    const cx = Math.round(sx(x, z));
    for (let y = Math.floor(sy(height, z)); y < Math.ceil(sy(0, z)); y++)
      for (let i = 0; i < w; i++)
        this.put(
          cx - Math.floor(w / 2) + i,
          y,
          z,
          i === 0 && w > 1 ? mix(color, hex("#ffffff"), 0.15) : color,
        );
  }

  /** A line between two points in the world, sagging by `sag` metres in the middle. */
  line3(
    a: [number, number, number],
    b: [number, number, number],
    color: RGB,
    sag = 0,
  ): void {
    const ax = sx(a[0], a[2]);
    const ay = sy(a[1], a[2]);
    const bx = sx(b[0], b[2]);
    const by = sy(b[1], b[2]);
    const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))) + 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const z = a[2] + (b[2] - a[2]) * t;
      const droop = (Math.sin(t * Math.PI) * sag * F) / z;
      this.put(
        Math.round(ax + (bx - ax) * t),
        Math.round(ay + (by - ay) * t + droop),
        z,
        mix(color, this.light.fog, Math.min(1, z / 150) * this.light.haze),
      );
    }
  }
}

export function paintCity(light: Light): Pixels {
  const scene = new Scene(light);
  const { px } = scene;
  paintSky(px, light, VY, 11);
  const fogAt = (z: number) => Math.min(1, z / 150) * light.haze;

  // Far towers beyond the end of the street.
  const towers = seeded(5);
  for (let x = -260; x < 260; ) {
    const w = 18 + towers() * 30;
    const h = 60 + towers() * 120;
    const kind = towers();
    scene.facing(x, x + w, 0, h, 520, 0.3, (u, v) => {
      if (kind < 0.3 && v < 0.12 && Math.abs(u - 0.5) > 0.5 - v * 3)
        return undefined;
      const lit =
        light.lamps > 0 &&
        Math.floor(v * h * 0.5) % 2 === 0 &&
        grain(Math.floor(u * w * 0.5), Math.floor(v * h * 0.25), 61) <
          light.lamps * 0.5;
      return lit
        ? { color: WARM, emit: 0.6 }
        : { color: mix(hex("#5a6070"), hex("#8a909a"), u > 0.85 ? 0.6 : 0) };
    });
    if (kind < 0.3 && light.lamps > 0.1) {
      const tx = Math.round(sx(x + w / 2, 520));
      const ty = Math.round(sy(h + 10, 520));
      px.set(tx, ty, hex("#ff4a4a"));
      px.glow(tx, ty, hex("#ff4a4a"), 4, 0.6);
    }
    x += w + 4 + towers() * 10;
  }

  // The street itself: facades on both sides and the ground, one pixel at a time.
  const lamps: [number, number][] = [];
  for (let z = 7; z < 140; z += 16) {
    lamps.push([-KERB - 0.6, z]);
    lamps.push([KERB + 0.6, z + 8]);
  }
  for (let y = 0; y < CITY_H; y++)
    for (let x = 0; x < CITY_W; x++) {
      const dx = x + 0.5 - VX;
      // A facade.
      const side = dx < 0 ? LEFT : RIGHT;
      const fz = (FACADE * F) / Math.abs(dx);
      const block = blockAt(side, fz);
      const wy = EYE + ((VY - y - 0.5) * fz) / F;
      if (block !== undefined && wy >= 0 && wy <= block.h) {
        const u = dx < 0 ? fz - block.z0 : block.z1 - fz;
        const texel = facade(block, u, wy, fz / F, light);
        const towardSun = dx < 0 === light.sunSide > 0;
        scene.put(x, y, fz, scene.shade(texel, fz, towardSun ? 0.95 : 0.12));
        continue;
      }
      // The ground.
      if (y + 0.5 <= VY) continue;
      const z = (EYE * F) / (y + 0.5 - VY);
      const wx = (dx * z) / F;
      if (Math.abs(wx) > FACADE + 0.01) continue;
      const pixel = z / F;
      let color: RGB;
      let facing = 0.5;
      let wet = 0;
      if (Math.abs(wx) < KERB) {
        // Asphalt with patches, a worn centre line, a manhole.
        const patch = noise(wx * 0.3, z * 0.08, 9);
        color = mix(
          hex("#34363c"),
          hex("#24262b"),
          patch * 0.6 + grain(x, y, 6) * 0.15,
        );
        if (Math.abs(wx) < 0.08 + pixel * 0.5 && z % 6 < 3)
          color = mix(color, hex("#d8c890"), 0.55);
        const hole = Math.hypot(wx - 1.6, z - 13);
        if (hole < 0.45) color = hex("#202226");
        if (Math.abs(hole - 0.45) < 0.06) color = hex("#4a4a48");
        wet = noise(wx * 0.35, z * 0.12, 41) > 0.5 ? 0.75 : 0.25;
        // The gutter along the kerb holds water.
        if (KERB - Math.abs(wx) < 0.5) wet = 0.8;
      } else if (Math.abs(wx) < KERB + 0.22) {
        color = STONE;
        facing = 0.9;
      } else {
        // Pavement slabs.
        const joint =
          pixel < 0.1 && ((Math.abs(wx) - KERB) % 1.1 < 0.06 || z % 1.1 < 0.06);
        color = mix(
          hex("#8a857c"),
          hex("#6a665e"),
          joint
            ? 0.7
            : grain(Math.floor(wx / 1.1), Math.floor(z / 1.1), 4) * 0.35,
        );
        wet = noise(wx * 0.5, z * 0.2, 13) > 0.62 ? 0.5 : 0.12;
      }
      let shaded = surface(light, color, Math.min(1, z / 150), facing);
      // Pools of lamp light on the ground.
      if (light.lamps > 0.3)
        for (const [lx, lz] of lamps) {
          const d = Math.hypot(wx - lx * 0.75, (z - lz) * 0.8);
          if (d < 6)
            shaded = add(
              shaded,
              hex("#ffd890"),
              (1 - d / 6) ** 2 * 0.4 * light.lamps,
            );
        }
      // Light spilling from the shop windows onto the pavement.
      if (Math.abs(wx) > KERB) {
        const near = FACADE - Math.abs(wx);
        const shop = blockAt(wx < 0 ? LEFT : RIGHT, z);
        if (shop !== undefined && near < 2.5) {
          const u = wx < 0 ? z - shop.z0 : shop.z1 - z;
          const lit = facade(shop, u, 1.5, 0.05, light);
          if (lit.emit !== undefined && lit.emit > 0)
            shaded = add(
              shaded,
              hex("#ffc880"),
              (1 - near / 2.5) * 0.25 * lit.emit,
            );
        }
      }
      scene.put(x, y, z, z > FAR ? light.fog : shaded);
      scene.wet[y * CITY_W + x] = z > FAR ? 0 : wet;
    }

  // The near end walls of taller blocks, standing above their neighbours.
  for (const [side, list] of [
    [-1, LEFT],
    [1, RIGHT],
  ] as const)
    list.forEach((block, k) => {
      const before = list[k - 1];
      if (before === undefined || before.h >= block.h) return;
      scene.facing(
        side * FACADE,
        side * (FACADE + 14),
        before.h,
        block.h,
        block.z0,
        0.4,
        (u, v) => {
          const y = block.h - v * (block.h - before.h);
          const texel = facade(
            block,
            (side < 0 ? 1 - u : u) * 14 + 0.3,
            y,
            block.z0 / F,
            light,
          );
          return { ...texel, color: mix(texel.color, hex("#000000"), 0.12) };
        },
      );
    });

  // The elevated railway across the street: a girder deck on brick piers, a train on it.
  const BRIDGE = 58;
  scene.facing(-60, 60, 0, 8.2, BRIDGE, 0.5, (u, v) => {
    const x = u * 120 - 60;
    const y = 8.2 - v * 8.2;
    if (y > 6.4) {
      const rivet = Math.floor((x + 60) / 0.6) % 4 === 0;
      return {
        color:
          y > 7.9 ? hex("#7a7e84") : rivet ? hex("#30343a") : hex("#4a4e55"),
      };
    }
    // Piers every 12 m, arches between.
    const at = (((x + 6) % 12) + 12) % 12;
    const pier = at < 1.6;
    const arch =
      6.4 - 1.6 * Math.sqrt(Math.max(0, 1 - ((at - 6.8) / 5.2) ** 2));
    if (pier || y > arch) {
      const course = Math.floor(y / 0.3);
      return {
        color: mix(
          hex("#7a4a3c"),
          hex("#4a2a22"),
          grain(Math.floor((x + 60 + course * 0.3) / 0.7), course, 8) * 0.4,
        ),
      };
    }
    return undefined;
  });
  scene.facing(-60, 60, 8.2, 9.0, BRIDGE, 0.5, (u, v) =>
    v > 0.6 || (u * 240) % 2 < 0.6 ? { color: hex("#3a3d42") } : undefined,
  );
  scene.facing(-26, 34, 9.0, 12.2, BRIDGE - 0.5, 0.5, (u, v) => {
    const car = (u * 60) % 15;
    if (car > 14.6) return undefined;
    if (v < 0.12) return { color: hex("#c9cdd2") };
    if (v > 0.62 && v < 0.72) return { color: hex("#c8432f") };
    const win = car % 2.4 > 0.6 && car % 2.4 < 2.0 && v > 0.22 && v < 0.55;
    if (win)
      return light.lamps > 0.3
        ? { color: hex("#fff2c8"), emit: 1 }
        : { color: mix(hex("#1c2230"), light.sky[2], 0.3) };
    return { color: hex("#d8d6cc") };
  });
  for (let m = -48; m <= 48; m += 16) {
    scene.facing(m, m + 0.25, 9, 15, BRIDGE, 0.4, () => ({
      color: hex("#3a3d42"),
    }));
    scene.facing(m - 1.5, m + 1.75, 14.6, 15, BRIDGE, 0.4, () => ({
      color: hex("#3a3d42"),
    }));
  }
  scene.line3([-60, 14.4, BRIDGE], [60, 14.4, BRIDGE], hex("#1a1c20"));

  // Street lamps along both kerbs.
  const iron = hex("#26282d");
  for (const [lx, lz] of lamps) {
    const shaded = mix(surface(light, iron, 0, 0.5), light.fog, fogAt(lz));
    scene.post(lx, lz, 5.2, 0.16, shaded);
    const arm = lx < 0 ? 1.4 : -1.4;
    scene.line3([lx, 5.2, lz], [lx + arm, 5.3, lz], shaded);
    scene.facing(lx + arm - 0.3, lx + arm + 0.3, 5.0, 5.3, lz, 0.5, (_u, v) =>
      v > 0.6
        ? light.lamps > 0.3
          ? { color: hex("#fff4c8"), emit: 1 }
          : { color: hex("#8a8a80") }
        : { color: iron },
    );
    if (light.lamps > 0.3)
      px.glow(
        sx(lx + arm, lz),
        sy(4.95, lz),
        hex("#ffe2a0"),
        Math.min(26, 300 / lz),
        0.8 * light.lamps,
      );
  }

  // Wires strung across the street between the facades.
  for (const z of [10, 21, 34, 47, 70, 88]) {
    const h = 9 + grain(z, 0, 3) * 6;
    scene.line3([-FACADE, h, z], [FACADE, h - 1, z + 3], hex("#141518"), 0.8);
  }
  // Bunting of small flags over the street.
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const wx = -FACADE + t * 2 * FACADE;
    const z = 26 + t * 4;
    const wy = 8.2 - Math.sin(t * Math.PI) * 1.2;
    const flag = [
      hex("#c8433a"),
      hex("#e8c860"),
      hex("#3a7ac8"),
      hex("#f2f2e8"),
    ][i % 4] as RGB;
    scene.facing(wx - 0.18, wx + 0.18, wy - 0.45, wy, z, 0.7, (u, v) =>
      v < 1 - Math.abs(u - 0.5) * 2 ? { color: flag } : undefined,
    );
  }

  // Blade signs off the facades, lit after dark.
  const signs: [number, number, number, number, string, RGB][] = [
    [-1, 17, 3.9, 8.6, "HOTEL", hex("#ff4f9a")],
    [1, 6, 3.9, 7.2, "DINER", hex("#4ff0ff")],
    [-1, 31, 4.2, 8.4, "BAR", hex("#ffb84a")],
    [1, 40, 4.4, 9.6, "CAFE", hex("#ff6a4a")],
    [-1, 62, 4.4, 9.6, "INN", hex("#8aff8a")],
  ];
  const on = light.lamps > 0.2;
  for (const [side, z, y0, y1, text, tube] of signs) {
    const x0 = side * FACADE;
    const x1 = side * (FACADE - 1.3);
    scene.facing(x0, x1, y0, y1, z, 0.6, (u, v) => {
      if (u < 0.08 || u > 0.92 || v < 0.03 || v > 0.97)
        return { color: hex("#3a3d42") };
      if (signText(text, u, v))
        return on
          ? { color: tube, emit: 1 }
          : { color: mix(tube, hex("#707070"), 0.55) };
      return { color: hex("#1e1a22") };
    });
    if (on)
      for (let k = 0; k < text.length; k++)
        px.glow(
          sx((x0 + x1) / 2, z),
          sy(y1 - ((k + 0.5) / text.length) * (y1 - y0), z),
          tube,
          Math.min(20, 160 / z),
          0.5 * light.lamps,
        );
  }
  // The diner's awning over its windows on the near right.
  scene.facing(FACADE - 1.6, FACADE, 2.6, 3.4, 3.4, 0.8, (u, v) => {
    if (v > 0.8 && Math.floor(u * 12) % 2 === 1) return undefined;
    return {
      color: Math.floor(u * 6) % 2 === 0 ? hex("#b8383a") : hex("#e8dcc0"),
    };
  });

  // Parked cars and people, shrinking with distance.
  const cars: [number, number, RGB][] = [
    [-KERB + 1.0, 19, hex("#3a5a8a")],
    [KERB - 1.0, 27, hex("#8a3a32")],
    [-KERB + 1.0, 44, hex("#d8d4c4")],
    [KERB - 1.0, 66, hex("#2a2c30")],
  ];
  for (const [cx, cz, paint] of cars)
    scene.facing(cx - 0.9, cx + 0.9, 0.15, 1.45, cz, 0.6, (u, v) => {
      const cabin = v < 0.42;
      if (cabin && (u < 0.14 + (0.42 - v) * 0.5 || u > 0.86 - (0.42 - v) * 0.5))
        return undefined;
      if (cabin && v > 0.08 && u > 0.2 && u < 0.8)
        return { color: mix(hex("#1a1e26"), light.sky[2], 0.3) };
      if (v > 0.55 && v < 0.68 && (u < 0.16 || u > 0.84))
        return light.lamps > 0.3
          ? { color: hex("#ff3a2a"), emit: 1 }
          : { color: hex("#a02a22") };
      if (v > 0.9)
        return u < 0.25 || u > 0.75 ? { color: hex("#141414") } : undefined;
      if (v > 0.72 && v < 0.8 && u > 0.35 && u < 0.65)
        return { color: hex("#e8e4d8") };
      return { color: v < 0.5 ? mix(paint, hex("#ffffff"), 0.12) : paint };
    });
  const people: [number, number, RGB, boolean][] = [
    [-6.9, 15, hex("#5a4a6a"), false],
    [-6.4, 15.4, hex("#8a3a3a"), false],
    [6.8, 14, hex("#3a4a5a"), true],
    [-7, 24, hex("#6a5a3a"), false],
    [0.8, 38, hex("#2a2c34"), true],
    [6.9, 52, hex("#4a3a2a"), false],
  ];
  for (const [wx, wz, coat, umbrella] of people) {
    scene.facing(wx - 0.25, wx + 0.25, 0, 1.75, wz, 0.4, (u, v) => {
      if (v < 0.14)
        return Math.abs(u - 0.5) < 0.22 ? { color: hex("#c89878") } : undefined;
      if (v > 0.62)
        return u < 0.42 || u > 0.58 ? { color: hex("#1e1e22") } : undefined;
      return u > 0.08 && u < 0.92 ? { color: coat } : undefined;
    });
    if (umbrella && light.lamps > 0.6)
      scene.facing(wx - 0.6, wx + 0.6, 1.9, 2.25, wz, 0.4, (u, v) =>
        v > 0.5 || Math.abs(u - 0.5) < 0.35
          ? { color: hex("#2a3a6a") }
          : undefined,
      );
  }
  // Steam rising from the manhole on cold hours.
  if (light.lamps > 0.4 || light.haze > 0.5)
    for (let j = 0; j < 60; j++)
      for (let i = -14; i <= 14; i++) {
        const spread = 3 + j * 0.3;
        if (Math.abs(i) > spread) continue;
        const x =
          Math.round(sx(1.6, 13)) + i + Math.round(Math.sin(j * 0.25) * 4);
        const y = Math.round(sy(0, 13)) - j;
        px.dither(
          x,
          y,
          mix(light.fog, hex("#ffffff"), 0.35),
          (1 - j / 60) * 0.4 * (1 - Math.abs(i) / spread),
        );
      }

  px.bloom();

  // Reflections in the wet road: what stands above, mirrored about the horizon, broken by ripples.
  const copy = new Uint8ClampedArray(px.data);
  const sample = (x: number, y: number): RGB => {
    const cx = Math.min(CITY_W - 1, Math.max(0, x));
    const cy = Math.min(CITY_H - 1, Math.max(0, y));
    const i = (cy * CITY_W + cx) * 4;
    return [copy[i] ?? 0, copy[i + 1] ?? 0, copy[i + 2] ?? 0];
  };
  for (let y = VY + 1; y < CITY_H; y++)
    for (let x = 0; x < CITY_W; x++) {
      const wet = scene.wet[y * CITY_W + x] ?? 0;
      if (wet <= 0) continue;
      const ripple = Math.round(
        Math.sin(y * 2.3 + Math.floor(x / 9)) * ((y - VY) / 50),
      );
      const mirror = sample(x + ripple, Math.round(2 * VY - y));
      px.set(x, y, mix(px.get(x, y), mirror, wet * (0.3 + light.lamps * 0.35)));
    }

  // Light rain after dark.
  if (light.lamps > 0.6) {
    const rain = seeded(7);
    for (let k = 0; k < 220; k++) {
      const x = Math.floor(rain() * CITY_W);
      const y = Math.floor(rain() * CITY_H);
      const long = 3 + Math.floor(rain() * 4);
      for (let s = 0; s < long; s++)
        if (bayer(x, y + s) < 0.9)
          px.blend(x - Math.floor(s / 3), y + s, hex("#9aa8d0"), 0.22);
    }
  }
  return px;
}
