// The accent colour.

import {
  ACCENTS,
  type AccentChoice,
  findTheme,
  type Theme,
  type ThemeMode,
  withAccent,
} from "@workstation/protocol/themes";
import { ColorChoice, PickerGroup } from "@workstation/ui";
import { useEffect, useReducer, useState } from "react";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { activeTheme, appearanceFrom, onThemeChange } from "@/lib/theme.ts";
import { tryInPreview } from "./AppearancePreview.tsx";

export function themeKey(mode: ThemeMode) {
  return mode === "light" ? "appearance.lightTheme" : "appearance.darkTheme";
}

/** The accent picker: the theme's own colour, a set that sits on every theme, or one of your own. */
export function AccentSection({
  accent,
  onAccent,
}: {
  accent: AccentChoice;
  onAccent: (accent: AccentChoice) => void;
}) {
  const mode = activeTheme().mode;
  const appearance = appearanceFrom(usePreferences().preferences?.values);
  // The theme on screen before any accent, so each swatch shows the shade it would take on it.
  const base = findTheme(appearance[mode], mode, appearance.custom);
  const shade = (choice: AccentChoice) =>
    withAccent(base, choice).palette.accent;
  const custom = accent.startsWith("#");
  // The last custom colour stays on offer after picking another accent.
  const [customColor, setCustomColor] = useState(custom ? accent : "#8b5cf6");
  const choices: { id: AccentChoice; name: string; color: string }[] = [
    { id: "theme", name: "The theme's own", color: shade("theme") },
    ...ACCENTS.map((item) => ({
      id: item.id,
      name: item.name,
      color: shade(item.id),
    })),
  ];
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h4 className="text-sm font-medium">Accent colour</h4>
      </div>
      {/* Resting on a colour tries it in the preview, on the theme on screen. */}
      <div
        className="flex flex-wrap items-center gap-3"
        onPointerOver={(event) => {
          const name = (event.target as Element)
            .closest("button[aria-label]")
            ?.getAttribute("aria-label");
          const choice =
            name === "Your own colour"
              ? customColor
              : choices.find((item) => item.name === name)?.id;
          if (choice !== undefined && name !== null && name !== undefined)
            tryInPreview({
              theme: withAccent(base, choice),
              label: name.toLowerCase().startsWith("the theme")
                ? "the theme's own accent"
                : `${name.toLowerCase()} accent`,
            });
        }}
        onPointerLeave={() => tryInPreview({})}
      >
        <PickerGroup
          label="Accent colour"
          value={custom ? "custom" : accent}
          onChange={(choice) =>
            onAccent(choice === "custom" ? customColor : choice)
          }
        >
          {choices.map((choice) => (
            <ColorChoice
              key={choice.id}
              value={choice.id}
              name={choice.name}
              color={choice.color}
              chosen={accent === choice.id}
            />
          ))}
          <ColorChoice
            value="custom"
            name="Your own colour"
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
                onAccent(event.target.value);
              }}
              className="size-7 cursor-pointer rounded-md bg-muted p-0.5"
            />
            Choose your colour
          </label>
        ) : null}
      </div>
    </section>
  );
}

/** The theme on screen now, kept current as it changes. */
export function useShownTheme(): Theme {
  const [, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => onThemeChange(changed), []);
  return activeTheme();
}
