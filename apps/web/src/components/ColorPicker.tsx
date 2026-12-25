// The pick of a colour: the one it has by itself, a set that sits on every theme, or one of your own. Appearance's accent
// and the coordinator's face use it.

import { ACCENTS } from "@workstation/protocol/themes";
import { ColorChoice, PickerGroup } from "@workstation/ui";
import { useState } from "react";

const OWN_COLOR = "Your own colour";

export function ColorPicker({
  label,
  value,
  first,
  shade,
  onChange,
  onTry,
}: {
  label: string;
  /** The id of the first choice, a listed accent, or #rrggbb. */
  value: string;
  first: { id: string; name: string; color: string };
  /** A listed or own colour as the theme on screen shows it. */
  shade: (choice: string) => string;
  onChange: (choice: string) => void;
  /** The pointer rests on a choice, or on none. */
  onTry?: (choice?: { id: string; name: string }) => void;
}) {
  const custom = value.startsWith("#");
  // The last custom colour stays on offer after picking another.
  const [customColor, setCustomColor] = useState(custom ? value : "#8b5cf6");
  const choices = [
    first,
    ...ACCENTS.map(({ id, name }) => ({ id, name, color: shade(id) })),
  ];
  return (
    <div
      className="flex flex-wrap items-center gap-3"
      onPointerOver={(event) => {
        const name = (event.target as Element)
          .closest("button[aria-label]")
          ?.getAttribute("aria-label");
        if (name === OWN_COLOR) onTry?.({ id: customColor, name });
        const choice = choices.find((item) => item.name === name);
        if (choice !== undefined) onTry?.(choice);
      }}
      onPointerLeave={() => onTry?.()}
    >
      <PickerGroup
        label={label}
        value={custom ? "custom" : value}
        onChange={(choice) =>
          onChange(choice === "custom" ? customColor : choice)
        }
      >
        {choices.map((choice) => (
          <ColorChoice
            key={choice.id}
            value={choice.id}
            name={choice.name}
            color={choice.color}
            chosen={value === choice.id}
          />
        ))}
        <ColorChoice
          value="custom"
          name={OWN_COLOR}
          color={shade(customColor)}
          chosen={custom}
        />
      </PickerGroup>
      {custom ? (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          {/* No colour well in shadcn/ui: the browser's, framed in the theme's own colours. */}
          <input
            type="color"
            value={customColor}
            onChange={(event) => {
              setCustomColor(event.target.value);
              onChange(event.target.value);
            }}
            className="size-7 cursor-pointer rounded-md bg-muted p-0.5"
          />
          Choose your colour
        </label>
      ) : null}
    </div>
  );
}
