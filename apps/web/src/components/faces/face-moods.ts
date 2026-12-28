// How a face shows each mood: with which eyes, how wide they are open, and how the body sits. Everything is one of the
// style's own drawings; closed eyes are its happy ones upside down.

export type FaceMood =
  | "calm"
  | "attentive"
  | "joy"
  | "asleep"
  /** Asleep, with one eye open for the pointer that rests on it. */
  | "peeking"
  | "working"
  | "asking"
  | "pleased"
  | "failed";

export type FaceLook = {
  /** The kind of each eye, or "shut". */
  eyes: [string, string];
  open: number;
  body?: string;
};

/** Eyes that are only a line: they cannot open wider, or show where they look. */
const LINES = new Set(["happy", "grin", "squint"]);
const LYING = "rotate(5deg) scale(1.03, 0.93)";

export function lookOf(mood: FaceMood, own: string): FaceLook {
  const line = LINES.has(own);
  const flat = own === "bars";
  const both = (kind: string): [string, string] => [kind, kind];
  switch (mood) {
    case "calm":
      return { eyes: both(own), open: 1 };
    case "attentive":
      return { eyes: both(own), open: flat ? 1.65 : line ? 1 : 1.18 };
    case "joy":
      return { eyes: both(line ? "shine" : "happy"), open: 1.15 };
    case "asleep":
      return { eyes: both("shut"), open: 1, body: LYING };
    case "peeking":
      return { eyes: ["shut", line ? "dots" : own], open: 1, body: LYING };
    case "working":
      return {
        eyes: both(line ? "dots" : own),
        open: flat ? 1.2 : 0.86,
        body: "rotate(-3deg)",
      };
    case "asking":
      return { eyes: both("big"), open: 1.08, body: "scale(1.05)" };
    case "pleased":
      return { eyes: both(own === "happy" ? "grin" : "happy"), open: 1.1 };
    case "failed":
      return {
        eyes: both("squint"),
        open: 0.9,
        body: "rotate(-11deg) scale(1, 0.96)",
      };
  }
}
