// The faces are DiceBear's "gaze" (CC0 1.0, by DiceBear): a body in one of eleven shapes and two eyes of one of eleven
// kinds. There is no mouth. DiceBear picks the parts from a seed; here they are apart, so LiveFace can move each one.
import { Avatar, Style } from "@dicebear/core";
import gaze from "@dicebear/styles/gaze.json";

const style = new Style(gaze);

/** The face of a seed. Without a shade it keeps its own colour. */
export function drawFace(seed: string, shade: string | undefined) {
  return new Avatar(style, {
    seed,
    ...(shade === undefined ? {} : { bodyColor: shade }),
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
