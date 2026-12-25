// The faces are DiceBear's "gaze" (CC0 1.0, by DiceBear): a body in one of eleven shapes and two eyes of one of eleven
// kinds. There is no mouth. DiceBear picks the parts from a seed, and the owner may choose
// the shape and eyes; here they are apart, so LiveFace can move each one.
import { Avatar, Style } from "@dicebear/core";
import gaze from "@dicebear/styles/gaze.json";

const style = new Style(gaze);

/**
 * The shapes and eyes offered. Left out are those one cannot tell from another at the size of a face: the octagon (a
 * circle), small, tall and wide eyes (dots, beans and bars), and the grin and squint (happy). They still draw.
 */
export const SHAPES = {
  circle: "Circle",
  egg: "Egg",
  pill: "Pill",
  column: "Column",
  arch: "Arch",
  square: "Square",
  diamond: "Diamond",
  pentagon: "Pentagon",
  hexagon: "Hexagon",
  triangle: "Triangle",
} as const;
export const EYES = {
  dots: "Round",
  big: "Big",
  shine: "Shiny",
  beans: "Tall",
  bars: "Flat",
  happy: "Happy",
} as const;

/** Shapes where eyes far apart would sit on the edge. */
const NARROW = new Set(["column", "triangle", "diamond", "egg"]);

type Parts = typeof gaze.components;
type Shape = keyof Parts["shape"]["variants"];
type Eyes = keyof Parts["eyes"]["variants"];

/** An avatar is a seed, or `seed/shape/eyes` where the owner chose those. Anything else is a seed as a whole. */
function readAvatar(avatar: string): {
  seed: string;
  shape?: Shape;
  eyes?: Eyes;
} {
  const [seed, shape, eyes, more] = avatar.split("/");
  return seed &&
    shape !== undefined &&
    eyes !== undefined &&
    more === undefined &&
    Object.hasOwn(gaze.components.shape.variants, shape) &&
    Object.hasOwn(gaze.components.eyes.variants, eyes)
    ? { seed, shape: shape as Shape, eyes: eyes as Eyes }
    : { seed: avatar };
}

/** The avatar with another shape or other eyes. The rest, such as how it leans and its own colour, stays. */
export function withParts(
  avatar: string,
  change: { shape?: string; eyes?: string },
): string {
  const { seed } = readAvatar(avatar);
  const now = faceParts(avatar, undefined);
  const own = faceParts(seed, undefined);
  const shape = change.shape ?? now.shape;
  const eyes = change.eyes ?? now.eye;
  return shape === own.shape && eyes === own.eye
    ? seed
    : `${seed}/${shape}/${eyes}`;
}

/** The face of an avatar. Without a shade it keeps its own colour. */
export function drawFace(avatar: string, shade: string | undefined) {
  const { seed, shape, eyes } = readAvatar(avatar);
  const color = shade === undefined ? {} : { bodyColor: shade };
  if (shape === undefined || eyes === undefined)
    return new Avatar(style, { seed, ...color });
  const own = new Avatar(style, { seed }).toJSON().options as Record<
    string,
    unknown
  >;
  const apart = one(own.spacingVariant, "normal");
  const closer =
    NARROW.has(shape) &&
    shape !== one(own.shapeVariant, "") &&
    (apart === "wide" || apart === "far");
  return new Avatar(style, {
    seed,
    shapeVariant: shape,
    eyesVariant: eyes,
    ...(closer ? { spacingVariant: "snug" } : {}),
    ...color,
  });
}

/** An SVG element as the style describes it. */
export type Drawn = {
  name: string;
  attributes?: Record<string, string | { type: "color"; name: string }>;
  children?: Drawn[];
};

export type FaceParts = {
  shape: string;
  body: Drawn;
  /** Where the shape has its eyes. */
  eyesAt: string;
  /** Each eye's distance from the left, in a box of 16. */
  eyes: number[];
  eyeScale: number;
  eye: string;
  rotate: number;
  scale: number;
  /** `body`, `ink` (the eyes) and `glint`. */
  colors: Record<string, string>;
};

type Variants = Record<string, { elements: Drawn[] }>;
const variants = (part: "shape" | "eyes" | "spacing"): Variants =>
  gaze.components[part].variants as unknown as Variants;

const one = (value: unknown, otherwise: string): string => {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" ? first : otherwise;
};
const number = (value: unknown, otherwise: number): number =>
  typeof value === "number" ? value : otherwise;

const known = new Map<string, FaceParts>();

export function faceParts(seed: string, shade: string | undefined): FaceParts {
  const key = `${seed}\u0000${shade ?? ""}`;
  const before = known.get(key);
  if (before !== undefined) return before;
  const options = drawFace(seed, shade).toJSON().options as Record<
    string,
    unknown
  >;
  const shape = one(options.shapeVariant, "circle");
  const [body, look] = variants("shape")[shape]?.elements ?? [];
  if (body === undefined) throw new Error(`The style has no shape "${shape}".`);
  const ink = one(options.inkColor, "#0f172a");
  const parts: FaceParts = {
    shape,
    body,
    eyesAt: one(look?.children?.[0]?.attributes?.transform, "translate(20 46)"),
    eyes: (
      variants("spacing")[one(options.spacingVariant, "normal")]?.elements ?? []
    ).map((eye) =>
      Number.parseFloat(one(eye.attributes?.transform, "").slice(10)),
    ),
    eyeScale: number(options.eyesScale, 1),
    eye: one(options.eyesVariant, "dots"),
    rotate: number(options.shapeRotate, 0),
    scale: number(options.shapeScale, 1),
    colors: {
      body: one(options.bodyColor, "#9cc8fb"),
      ink,
      glint: ink === "#ffffff" ? "#0f172a" : "#ffffff",
    },
  };
  known.set(key, parts);
  return parts;
}

/** One kind of eye, in a box of 16. */
export const eyeOf = (kind: string): Drawn[] =>
  variants("eyes")[kind]?.elements ?? [];
