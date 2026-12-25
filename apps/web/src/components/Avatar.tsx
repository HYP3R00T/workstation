// The coordinator's avatar: a DiceBear "gaze" face (CC0 1.0, by DiceBear), drawn here from its seed, so nothing is
// fetched. Without a colour each face keeps its own; with one, its body takes the profile's colour on the theme on
// screen. Drawn as an image, so the SVG's ids never clash with the page's or another avatar's.
import { Avatar as DiceBear, Style } from "@dicebear/core";
import gaze from "@dicebear/styles/gaze.json";
import type { ProjectColor } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { useProjectColor } from "./ProjectIcon.tsx";

/** The faces offered in Preferences, one for each of gaze's eleven shapes and three more; any seed draws one. */
export const AVATAR_SEEDS = [
  "Briar",
  "Atlas",
  "Cosmo",
  "Echo",
  "Fable",
  "Gale",
  "Juno",
  "Kite",
  "Lumen",
  "Moss",
  "Orbit",
  "Pebble",
  "Delta",
  "Sorrel",
] as const;

/** A face fills two thirds of its picture. Cut to this, the widest shape just fits, and a small face is still a face. */
const CUT = "8 8 84 84";

const style = new Style(gaze);
const drawn = new Map<string, string>();

function avatarUri(seed: string, shade: string | undefined): string {
  const key = `${seed}\u0000${shade ?? ""}`;
  let uri = drawn.get(key);
  if (uri === undefined) {
    const svg = new DiceBear(style, {
      seed,
      ...(shade === undefined ? {} : { bodyColor: shade }),
    })
      .toString()
      .replace('viewBox="0 0 100 100"', `viewBox="${CUT}"`);
    uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    drawn.set(key, uri);
  }
  return uri;
}

/** The face, sized by `className` (default 1.5rem). */
export function Avatar({
  avatar,
  color,
  className,
}: {
  avatar: string;
  color: ProjectColor;
  className?: string;
}) {
  const shade = useProjectColor(color);
  return (
    <img
      alt=""
      aria-hidden
      draggable={false}
      src={avatarUri(avatar, shade)}
      className={cn("size-6 shrink-0 select-none", className)}
    />
  );
}
