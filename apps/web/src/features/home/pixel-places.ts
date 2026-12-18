// Mountains, Coast and Hills, each a small world in metres painted in depth by `Land`. Everything comes from fixed
// seeds, so a place is the same place at every hour; only the light, the lamps and the sky change.
import {
  grain,
  hex,
  type Light,
  mix,
  type Pixels,
  type RGB,
  seeded,
} from "./pixel-kit.ts";
import {
  broadleaf,
  fbm,
  house,
  Land,
  noise,
  pine,
  ridged,
  smooth,
} from "./pixel-land.ts";

/** A lake in a forested valley, a mountain range behind it, a jetty and a cabin on the shore. */
export function paintMountains(light: Light): Pixels {
  const land = new Land(light, { horizon: 150, eye: 3.2, far: 6000 });
  const valley = (z: number) =>
    34 + z * 0.42 + (fbm(z / 260, 3, 8, 3) - 0.5) * 90;
  const height = (x: number, z: number) => {
    const bed =
      -2.5 -
      z * 0.004 +
      smooth(15, 4, z) * 3.4 +
      (fbm(x / 9, z / 9, 2, 2) - 0.5) * 0.6;
    const side = Math.abs(x) - valley(z);
    const slope =
      side > 0 ? side * (0.32 + fbm(x / 300, z / 300, 4, 3) * 0.5) : 0;
    const forest =
      side > 0 ? noise(x / 7, z / 7, 6) * 5 * smooth(400, 50, slope) : 0;
    const bank = side > 0 ? slope + forest - 1 : -99;
    const rise = smooth(1300, 3200, z);
    const range =
      rise > 0
        ? rise *
          (220 + 1150 * ridged(x / 1500 + 7.3, z / 1500 + 2.1, 9) ** 1.35)
        : -99;
    return Math.max(bed, bank, range);
  };
  const snowline = (x: number, z: number) =>
    950 + noise(x / 260, z / 260, 4) * 260;
  land.terrain(
    height,
    (x, z, h, slope) => {
      if (h < 0)
        return {
          color: mix(hex("#6a7a5a"), hex("#3a4a3a"), Math.min(1, -h / 2)),
        };
      if (h < 1.3) {
        const stone = grain(Math.floor(x * 3), Math.floor(z * 3), 5);
        return { color: mix(hex("#8a8274"), hex("#5a544a"), stone * 0.7) };
      }
      if (h > snowline(x, z) && slope < 0.75) {
        const drift = noise(x / 40, z / 40, 9);
        return {
          color: mix(hex("#f4f6fa"), hex("#c8d2e2"), drift * 0.4 + slope * 0.4),
        };
      }
      if (slope > 0.55 || h > 520) {
        const strata =
          Math.sin(h * 0.09 + noise(x / 120, z / 120, 3) * 4) * 0.5 + 0.5;
        return { color: mix(hex("#7a7670"), hex("#4e4c4a"), strata * 0.6) };
      }
      if (h > 300)
        return {
          color: mix(hex("#6a7a48"), hex("#8a8a5a"), noise(x / 30, z / 30, 2)),
        };
      const shade = grain(Math.floor(x / 2), Math.floor(z / 2), 7);
      return { color: mix(hex("#2c4a2e"), hex("#1a3020"), shade * 0.6) };
    },
    { water: 0 },
  );
  // Pines along both shores, largest nearest.
  const random = seeded(17);
  for (let k = 0; k < 160; k++) {
    const z = 10 + random() ** 1.6 * 260;
    const side = random() < 0.5 ? -1 : 1;
    const x = side * (valley(z) + 2 + random() * 40);
    const base = height(x, z);
    if (base < 1.4) continue;
    pine(land, x, z, base - 0.5, 9 + random() * 14, k);
  }
  pine(land, -15.5, 9, 0, 17, 401);
  pine(land, -12.8, 11.5, 0, 12, 402);
  pine(land, 18, 12, 0, 15, 403);
  // A wooden jetty out into the lake, a rowing boat tied to its end.
  const plank = hex("#7a5a3a");
  for (let z = 13; z < 34; z += 0.35)
    land.facing(3.2, 5.2, 0.45, 0.62, z, 0.8, () => ({
      color:
        Math.floor(z * 3) % 3 === 0 ? mix(plank, hex("#000000"), 0.25) : plank,
    }));
  for (let z = 14; z < 34; z += 4) {
    land.facing(3.2, 3.42, -0.5, 1.2, z, 0.5, () => ({
      color: hex("#4a3424"),
    }));
    land.facing(4.98, 5.2, -0.5, 1.2, z, 0.5, () => ({
      color: hex("#4a3424"),
    }));
  }
  land.facing(5.6, 8.4, 0, 0.55, 30, 0.7, (u, v) => {
    if (v > 0.4 && (u < 0.08 + (v - 0.4) || u > 0.92 - (v - 0.4)))
      return undefined;
    return { color: v < 0.25 ? hex("#e8e0cc") : hex("#8a3a2a") };
  });
  // A cabin on the far shore, its window lit in the evening, smoke from the chimney.
  const cabinZ = 120;
  const cabinX = -(valley(cabinZ) + 6);
  const cabinBase = Math.max(1.2, height(cabinX, cabinZ));
  house(land, cabinX, cabinZ, cabinBase - 0.3, {
    w: 7,
    h: 3.2,
    wall: hex("#7a4a2e"),
    roof: hex("#3a3a3e"),
    seed: 3,
    chimney: true,
  });
  return land.finish();
}

/** A clifftop path above a bay: chalk cliffs and a cove beach curving away, sea stacks, a lighthouse on the headland. */
export function paintCoast(light: Light): Pixels {
  // The sea is to the right of the shoreline; a beach runs along it below the cliffs, wide near you, gone by the headland.
  const coast = (z: number) =>
    3 -
    z * 0.45 +
    (fbm(z / 220, 1, 3, 3) - 0.5) * 50 +
    120 * Math.exp(-(((z - 470) / 60) ** 2));
  const beachWidth = (z: number) => 4 + 24 * smooth(560, 260, z);
  const stacks: [number, number, number, number][] = [
    [-45, 250, 9, 26],
    [-22, 330, 5, 15],
    [-30, 390, 4, 11],
    [70, 660, 13, 34],
  ];
  const height = (x: number, z: number) => {
    const d = coast(z) - x;
    const top =
      34 + 22 * fbm(x / 160, z / 160, 5, 4) + smooth(1500, 3500, z) * 140;
    let h: number;
    if (d < 0) h = -0.8 + d * 0.06;
    else {
      const beach = beachWidth(z);
      h =
        d < beach ? d * 0.06 : Math.min(beach * 0.06 + (d - beach) * 3.2, top);
      // Fallen rocks at the foot of the cliff.
      if (d > beach - 4 && d < beach + 2) h += noise(x / 1.5, z / 1.5, 7) * 1.6;
      h += noise(x / 5, z / 5, 4) * 1.2 * smooth(top - 6, top, h);
    }
    for (const [sx, sz, r, sh] of stacks) {
      const dist = Math.hypot(x - sx, (z - sz) * 0.8);
      if (dist < r)
        h = Math.max(h, sh * (1 - (dist / r) ** 6) + noise(x, z, 9) * 2);
    }
    return h;
  };
  const land = new Land(light, {
    horizon: 132,
    eye: height(-8, 3) + 7,
    far: 5000,
  });
  land.terrain(
    height,
    (x, z, h, slope) => {
      if (h < 0)
        return {
          color: mix(hex("#d8c89a"), hex("#2e6a72"), Math.min(1, -h * 2)),
        };
      if (h < 3 && slope < 0.4) {
        const ripple =
          Math.sin(z * 1.3 + noise(x / 4, z / 4, 1) * 4) > 0.8 ? 0.15 : 0;
        return {
          color: mix(
            hex("#e2cc98"),
            hex("#b89a6a"),
            ripple + grain(Math.floor(x * 4), Math.floor(z * 4), 2) * 0.12,
          ),
        };
      }
      if (slope > 0.5) {
        const strata =
          Math.sin(h * 0.9 + noise(x / 20, z / 20, 3) * 3) * 0.5 + 0.5;
        return {
          color: mix(
            hex("#e0d6c0"),
            hex("#a89a80"),
            strata * 0.5 + slope * 0.2,
          ),
        };
      }
      const tuft = noise(x / 3, z / 3, 6);
      return { color: mix(hex("#6a8a3e"), hex("#8aa04e"), tuft * 0.6) };
    },
    { water: 0, waterColor: mix(light.sky[3], hex("#1e5468"), 0.6) },
  );
  // Waves: long crests rolling in, and foam where the sea meets the shore.
  land.waves(0, (x, z) => {
    const d = x - coast(z);
    const shore =
      d < 7 ? (1 - d / 7) * (0.5 + 0.5 * Math.sin(d * 1.6 - z * 0.05)) : 0;
    const crest = Math.sin(z * 0.22 + x * 0.03 + noise(x / 40, z / 40, 2) * 5);
    const swell = crest > 0.82 && z < 1500 ? (crest - 0.82) * 3 : 0;
    let stack = 0;
    for (const [sx, sz, r] of stacks) {
      const dist = Math.hypot(x - sx, (z - sz) * 0.8) - r;
      if (dist > 0 && dist < 3) stack = Math.max(stack, (1 - dist / 3) * 0.7);
    }
    return Math.max(shore, swell * 0.5, stack);
  });
  // Driftwood and a beached rowing boat on the sand near you.
  land.facing(
    5,
    8.6,
    height(6.8, 12),
    height(6.8, 12) + 0.6,
    12,
    0.7,
    (u, v) => {
      if (v < 0.4 && (u < 0.1 + (0.4 - v) || u > 0.9 - (0.4 - v) * 0.3))
        return undefined;
      return {
        color:
          v < 0.3 ? hex("#e8e0cc") : v < 0.55 ? hex("#3a6a8a") : hex("#2a4a62"),
      };
    },
  );
  land.facing(-6, -2.5, height(-4, 9), height(-4, 9) + 0.25, 9, 0.6, (u) => ({
    color: u > 0.9 ? hex("#6a5a48") : hex("#9a8a72"),
  }));
  // The lighthouse on the headland: a white tower with red bands, its lamp turning at night.
  const lx = coast(470) - 14;
  const lz = 470;
  const base = height(lx, lz);
  land.facing(lx - 2.4, lx + 2.4, base, base + 24, lz, 0.6, (u, v) => {
    const taper = 0.18 + v * 0.17;
    if (v < 0.12) {
      if (v < 0.03)
        return Math.abs(u - 0.5) < 0.06 ? { color: hex("#2a2a2a") } : undefined;
      if (Math.abs(u - 0.5) > 0.25) return undefined;
      return light.lamps > 0.3 && v > 0.05 && v < 0.11
        ? { color: hex("#fff4c8"), emit: 1 }
        : { color: v < 0.05 ? hex("#2a2a2a") : hex("#c8d8e0") };
    }
    if (v < 0.15)
      return Math.abs(u - 0.5) < 0.3 ? { color: hex("#2a2a2a") } : undefined;
    if (Math.abs(u - 0.5) > taper) return undefined;
    const band = Math.floor(v * 7) % 2 === 1;
    const side = (u - 0.5) * light.sunSide > 0.05;
    const color = band ? hex("#b83a32") : hex("#f2efe6");
    return { color: side ? color : mix(color, hex("#000000"), 0.2) };
  });
  house(land, lx + 6, lz, height(lx + 6, lz) - 0.2, {
    w: 7,
    h: 3,
    wall: hex("#f0ece0"),
    roof: hex("#3a4a5a"),
    seed: 5,
  });
  if (light.lamps > 0.3) {
    land.glow3(lx, base + 22.2, lz, hex("#fff4c8"), 14, 1);
    // The beam sweeping out over the sea.
    const bx = land.sx(lx, lz);
    const by = land.sy(base + 22.2, lz);
    for (let i = 4; i < 210; i++)
      for (let j = -Math.floor(i * 0.06); j <= Math.floor(i * 0.06); j++)
        land.px.blend(
          bx + i,
          by + j + i * 0.04,
          hex("#fff4c8"),
          0.22 * (1 - i / 210) * light.lamps,
        );
  }
  // A sailing boat on the bay.
  land.facing(118, 128, 0, 13, 560, 0.7, (u, v) => {
    if (v > 0.85)
      return u > 0.1 && u < 0.9 - (v - 0.85) * 2
        ? { color: hex("#2a2a30") }
        : undefined;
    if (Math.abs(u - 0.5) < 0.03) return { color: hex("#3a3a3a") };
    if (u > 0.53 && u < 0.53 + (v / 0.85) * 0.38)
      return { color: hex("#f4f0e6") };
    if (u < 0.47 && u > 0.47 - (v / 0.85) * 0.25 && v > 0.2)
      return { color: hex("#e8e0d0") };
    return undefined;
  });
  // Gulls by day.
  if (light.lamps < 0.4)
    for (const [gx, gy] of [
      [300, 60],
      [312, 54],
      [352, 76],
    ] as const) {
      const gull = mix(hex("#f8f8f8"), light.fog, 0.2);
      land.px.set(gx, gy, gull);
      land.px.set(gx - 1, gy - 1, gull);
      land.px.set(gx + 1, gy - 1, gull);
      land.px.set(gx - 2, gy - 1, gull);
      land.px.set(gx + 2, gy - 1, gull);
    }
  return land.finish();
}

/** Rolling farmland from a hilltop: a patchwork of fields and hedges, a village, a windmill, a road winding away. */
export function paintHills(light: Light): Pixels {
  const road = (z: number) => 6 + 26 * Math.sin(z / 85) + z * 0.05;
  const cell = (x: number, z: number) => {
    const wx = x + (noise(z / 180, 0, 7) - 0.5) * 90;
    const cx = Math.floor(wx / 75);
    const cz = Math.floor(z / 58);
    const ex = Math.min(wx - cx * 75, (cx + 1) * 75 - wx);
    const ez = Math.min(z - cz * 58, (cz + 1) * 58 - z);
    return { cx, cz, edge: Math.min(ex, ez * 1.3) };
  };
  const ground = (x: number, z: number) =>
    30 * fbm(x / 420, z / 420, 1, 4) +
    16 * fbm(x / 150, z / 150, 2, 3) +
    smooth(1500, 3200, z) * (90 + 220 * fbm(x / 900, z / 900, 4, 4)) +
    smooth(40, 4, z) * 8;
  const height = (x: number, z: number) => {
    const h = ground(x, z);
    const { edge } = cell(x, z);
    const hedge =
      edge < 1.4 && z < 1400 && Math.abs(x - road(z)) > 4
        ? 1.8 * (0.7 + noise(x / 2, z / 2, 3) * 0.6)
        : 0;
    return h + hedge;
  };
  const land = new Land(light, {
    horizon: 128,
    eye: ground(0, 4) + 7,
    far: 6000,
  });
  const crops = [
    hex("#c8a64e"),
    hex("#6a4a32"),
    hex("#5a8a3a"),
    hex("#d8c83a"),
    hex("#76a04a"),
    hex("#8aa850"),
  ];
  land.terrain(height, (x, z, h, slope) => {
    if (Math.abs(x - road(z)) < 2.2 && z < 1800) {
      const rut = Math.abs(Math.abs(x - road(z)) - 0.9) < 0.25;
      return { color: rut ? hex("#8a7a62") : hex("#b8a888") };
    }
    const { cx, cz, edge } = cell(x, z);
    if (edge < 1.4 && z < 1400)
      return {
        color: mix(hex("#2e4a24"), hex("#1e3418"), noise(x / 1.5, z / 1.5, 8)),
      };
    if (z > 1500)
      return {
        color: mix(hex("#5a7a4a"), hex("#4a6040"), noise(x / 80, z / 80, 4)),
      };
    const pick = Math.floor(grain(cx, cz, 11) * crops.length);
    const crop = crops[pick] as RGB;
    // Furrows and crop rows on ploughed and sown fields, a little grain everywhere.
    const rows =
      (pick === 0 || pick === 1 || pick === 3) &&
      Math.sin((x + cx * 7) * 1.4) > 0.55
        ? 0.22
        : 0;
    const speck = grain(Math.floor(x), Math.floor(z), 5) * 0.12;
    const flower =
      pick === 5 && grain(Math.floor(x * 2), Math.floor(z * 2), 6) > 0.96;
    if (flower) return { color: hex("#f0e8f0") };
    return {
      color: mix(
        crop,
        hex("#2a2418"),
        rows + speck + slope * 0.3 + (h < 0 ? 0 : 0),
      ),
    };
  });
  const random = seeded(29);
  // Trees along the hedges, standing in the corners of fields.
  for (let k = 0; k < 220; k++) {
    const z = 18 + random() ** 1.5 * 1100;
    const x = (random() - 0.5) * z * 2.2;
    const { edge } = cell(x, z);
    if (edge > 2.5 || Math.abs(x - road(z)) < 5) continue;
    broadleaf(
      land,
      x,
      z,
      ground(x, z) - 0.3,
      7 + random() * 6,
      k,
      mix(hex("#3a6a2e"), hex("#5a7a2a"), random()),
    );
  }
  // The village: houses about a green, a church with a spire.
  const roofs = [
    hex("#8a3a2a"),
    hex("#6a3a2a"),
    hex("#4a4a52"),
    hex("#9a5a3a"),
  ];
  const walls = [
    hex("#e8dcc4"),
    hex("#d8c8a4"),
    hex("#c8b494"),
    hex("#f0e8d8"),
  ];
  for (let k = 0; k < 16; k++) {
    const z = 190 + random() * 140;
    const x = -150 + random() * 110;
    if (Math.abs(x - road(z)) < 6) continue;
    house(land, x, z, ground(x, z) - 0.3, {
      w: 7 + random() * 5,
      h: 3 + random() * 2.5,
      wall: walls[k % walls.length] as RGB,
      roof: roofs[(k * 3) % roofs.length] as RGB,
      seed: k,
      chimney: random() > 0.4,
    });
  }
  const churchX = -95;
  const churchZ = 300;
  const churchBase = ground(churchX, churchZ);
  land.facing(
    churchX - 2.2,
    churchX + 2.2,
    churchBase,
    churchBase + 22,
    churchZ - 1,
    0.6,
    (u, v) => {
      if (v < 0.45)
        return Math.abs(u - 0.5) < (v / 0.45) * 0.5
          ? { color: u > 0.5 ? hex("#4a4e58") : hex("#6a707a") }
          : undefined;
      if (v > 0.55 && v < 0.65 && Math.abs(u - 0.5) < 0.12)
        return { color: hex("#2a2a30") };
      return { color: u > 0.62 ? hex("#9a9284") : hex("#c8bea8") };
    },
  );
  house(land, churchX + 6, churchZ, churchBase - 0.3, {
    w: 12,
    h: 6,
    wall: hex("#c8bea8"),
    roof: hex("#4a4e58"),
    seed: 40,
  });
  // The windmill on its rise, sails set in a cross.
  const mx = 105;
  const mz = 420;
  const mb = ground(mx, mz);
  land.facing(mx - 3, mx + 3, mb, mb + 15, mz, 0.6, (u, v) => {
    if (v < 0.16)
      return Math.abs(u - 0.5) < 0.32 ? { color: hex("#5a4036") } : undefined;
    const taper = 0.26 + v * 0.18;
    if (Math.abs(u - 0.5) > taper) return undefined;
    if (v > 0.7 && v < 0.85 && Math.abs(u - 0.5) < 0.07)
      return { color: hex("#3a2a22") };
    return { color: u > 0.55 ? hex("#c8beaa") : hex("#ece4d2") };
  });
  const hub: [number, number, number] = [mx, mb + 12.5, mz - 1];
  for (const angle of [
    0.4,
    0.4 + Math.PI / 2,
    0.4 + Math.PI,
    0.4 + (3 * Math.PI) / 2,
  ]) {
    const tip: [number, number, number] = [
      mx + Math.cos(angle) * 9,
      mb + 12.5 + Math.sin(angle) * 9,
      mz - 1,
    ];
    land.line3(hub, tip, hex("#4a3a2e"));
    const side: [number, number, number] = [
      tip[0] - Math.sin(angle) * 1.6,
      tip[1] + Math.cos(angle) * 1.6,
      mz - 1,
    ];
    land.line3(
      [hub[0] - Math.sin(angle) * 0.8, hub[1] + Math.cos(angle) * 0.8, mz - 1],
      side,
      hex("#d8d0c0"),
    );
    land.line3(side, tip, hex("#d8d0c0"));
  }
  // Sheep grazing in the nearest pasture.
  for (let k = 0; k < 14; k++) {
    const z = 24 + random() * 70;
    const x = (random() - 0.5) * z * 1.4;
    const { cx, cz, edge } = cell(x, z);
    if (edge < 3 || Math.floor(grain(cx, cz, 11) * crops.length) !== 2)
      continue;
    const base = ground(x, z);
    land.facing(x - 0.6, x + 0.6, base, base + 0.8, z, 0.7, (u, v) => {
      if (v > 0.7)
        return u < 0.25 || u > 0.75 ? { color: hex("#2a2a2a") } : undefined;
      if (u > 0.78 && v < 0.5) return { color: hex("#2a2a2a") };
      return u < 0.82 ? { color: hex("#f0ece0") } : undefined;
    });
  }
  return land.finish();
}

export const LANDS = {
  mountains: paintMountains,
  coast: paintCoast,
  hills: paintHills,
};
