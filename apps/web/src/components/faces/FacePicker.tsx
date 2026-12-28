// The one row of faces to pick from, for the coordinator and for agents: one for each clearly different shape.
import type { ProjectColor } from "@workstation/protocol";
import { GlyphChoice, PickerGroup } from "@workstation/ui";
import { Avatar } from "./Avatar.tsx";

/** Each face is drawn from its seed, a word that means nothing else. Any other seed draws a face too. */
export const FACES = [
  { seed: "Briar", color: "Blue", shape: "circle" },
  { seed: "Atlas", color: "Pink", shape: "triangle" },
  { seed: "Delta", color: "Teal", shape: "square" },
  { seed: "Moss", color: "Violet", shape: "hexagon" },
  { seed: "Leaf", color: "Green", shape: "egg" },
  { seed: "Orbit", color: "Orange", shape: "column" },
  { seed: "Plum", color: "Blue", shape: "diamond" },
  { seed: "Gale", color: "Pink", shape: "arch" },
] as const;

export function FacePicker({
  value,
  color,
  onChange,
}: {
  /** The seed it has now. One that is not in the row comes first, so the row always shows what it is. */
  value: string;
  color: ProjectColor;
  onChange: (seed: string) => void;
}) {
  const offered = FACES.map(({ seed, color: own, shape }) => ({
    seed: seed as string,
    // A colour that was set covers the face's own.
    name: color === "default" ? `${own} ${shape}` : `Face: ${shape}`,
  }));
  const known = value === "" || offered.some(({ seed }) => seed === value);
  return (
    <PickerGroup label="Face" value={value} onChange={onChange}>
      {[
        ...(known ? [] : [{ seed: value, name: "As it is now" }]),
        ...offered,
      ].map(({ seed, name }) => (
        <GlyphChoice
          key={seed}
          value={seed}
          name={name}
          chosen={seed === value}
          large
        >
          <Avatar avatar={seed} color={color} className="size-9" />
        </GlyphChoice>
      ))}
    </PickerGroup>
  );
}
