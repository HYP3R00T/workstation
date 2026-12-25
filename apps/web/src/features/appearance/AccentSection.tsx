// The accent colour.

import {
  type AccentChoice,
  findTheme,
  type Theme,
  type ThemeMode,
  withAccent,
} from "@workstation/protocol/themes";
import { useEffect, useReducer } from "react";
import { ColorPicker } from "@/components/ColorPicker.tsx";
import { activeTheme, appearanceFrom, onThemeChange } from "@/lib/theme.ts";
import { usePreferences } from "@/state/preferences.tsx";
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
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h4 className="text-sm font-medium">Accent colour</h4>
      </div>
      {/* Resting on a colour tries it in the preview, on the theme on screen. */}
      <ColorPicker
        label="Accent colour"
        value={accent}
        first={{ id: "theme", name: "The theme's own", color: shade("theme") }}
        shade={shade}
        onChange={onAccent}
        onTry={(choice) =>
          tryInPreview(
            choice === undefined
              ? {}
              : {
                  theme: withAccent(base, choice.id),
                  label:
                    choice.id === "theme"
                      ? "the theme's own accent"
                      : `${choice.name.toLowerCase()} accent`,
                },
          )
        }
      />
    </section>
  );
}

/** The theme on screen now, kept current as it changes. */
export function useShownTheme(): Theme {
  const [, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => onThemeChange(changed), []);
  return activeTheme();
}
