// The coordinator's face: its shape, its eyes and its colour, each chosen apart. Every choice is drawn on the face as it
// is now, so it shows what picking it gives.

import type { CoordinatorProfile, FaceColor } from "@workstation/protocol";
import { withAccent } from "@workstation/protocol/themes";
import { cn, GlyphChoice, PickerGroup } from "@workstation/ui";
import { type ReactNode, useEffect, useRef } from "react";
import { Avatar } from "@/components/Avatar.tsx";
import { ColorPicker } from "@/components/ColorPicker.tsx";
import { EYES, faceParts, SHAPES, withParts } from "@/components/face-parts.ts";
import { useShownTheme } from "@/features/appearance/AccentSection.tsx";

/** The browser's colour well reports every step of a drag; only where it rests is saved. */
const SETTLE_MS = 250;

export function FacePicker({
  profile,
  save,
}: {
  profile: CoordinatorProfile;
  save: (patch: { avatar?: string; color?: FaceColor }) => void;
}) {
  const theme = useShownTheme();
  const { avatar, color } = profile;
  const now = faceParts(avatar, undefined);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settling.current), []);

  const row = (
    label: string,
    offered: Record<string, string>,
    chosen: string,
    part: "shape" | "eyes",
  ) => (
    <Row label={label}>
      <PickerGroup
        label={label}
        value={chosen}
        onChange={(next) =>
          save({ avatar: withParts(avatar, { [part]: next }) })
        }
      >
        {Object.entries(
          // One it has from before that is not offered stays in the row, so the row always shows what it is.
          chosen in offered ? offered : { [chosen]: "As it is", ...offered },
        ).map(([id, name]) => (
          <GlyphChoice
            key={id}
            value={id}
            name={name}
            chosen={id === chosen}
            large
          >
            <Avatar
              avatar={withParts(avatar, { [part]: id })}
              color={color}
              className="size-9"
            />
          </GlyphChoice>
        ))}
      </PickerGroup>
    </Row>
  );

  return (
    <div className="grid gap-2">
      {row("Shape", SHAPES, now.shape, "shape")}
      {row("Eyes", EYES, now.eye, "eyes")}
      <Row label="Colour" low>
        <ColorPicker
          label="Colour"
          value={color}
          first={{
            id: "default",
            name: "Its own",
            color: now.colors.body ?? "",
          }}
          shade={(choice) => withAccent(theme, choice).palette.accent}
          onChange={(next) => {
            clearTimeout(settling.current);
            settling.current = setTimeout(
              () => save({ color: next as FaceColor }),
              next.startsWith("#") ? SETTLE_MS : 0,
            );
          }}
        />
      </Row>
    </div>
  );
}

/** The label stands beside the first line of its choices, where they wrap too. */
function Row({
  label,
  low = false,
  children,
}: {
  label: string;
  /** Its choices are dots, not faces. */
  low?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2">
      <span
        className={cn("text-sm font-medium", low ? "leading-8" : "leading-12")}
      >
        {label}
      </span>
      {children}
    </div>
  );
}
