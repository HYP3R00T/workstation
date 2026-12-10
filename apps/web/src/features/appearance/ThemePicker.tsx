// "Select theme" from the palette or /theme: a quick list of every theme. Moving through it shows each theme on
// the window; Enter keeps it (as the theme for its kind, and switches to that kind), Escape puts the old one back.
import { allThemes, type Theme } from "@workstation/protocol/themes";
import { CheckIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Command as CommandRoot,
} from "@/components/ui/command.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { activeTheme, appearanceFrom, previewTheme } from "@/lib/theme.ts";

export function ThemePicker({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const preferences = usePreferences();
  const appearance = appearanceFrom(preferences.preferences?.values);
  const themes = allThemes(appearance.custom);
  const [current, setCurrent] = useState("");
  const [value, setValue] = useState("");

  // Start on the theme in use.
  useEffect(() => {
    if (!open) return;
    const id = activeTheme().id;
    setCurrent(id);
    setValue(id);
  }, [open]);

  // Preview the highlighted theme while the picker is open.
  useEffect(() => {
    if (!open) return;
    const theme = themes.find((item) => item.id === value);
    previewTheme(theme);
  }, [open, value, themes]);
  useEffect(() => {
    if (!open) previewTheme(undefined);
  }, [open]);

  const choose = (theme: Theme) => {
    previewTheme(undefined);
    onOpenChange(false);
    void preferences.setMany({
      [theme.mode === "light"
        ? "appearance.lightTheme"
        : "appearance.darkTheme"]: theme.id,
      "appearance.theme": appearance.mode === "system" ? "system" : theme.mode,
    });
  };

  const group = (mode: "light" | "dark") => (
    <CommandGroup heading={mode === "light" ? "Light" : "Dark"}>
      {themes
        .filter((theme) => theme.mode === mode)
        .map((theme) => (
          <CommandItem
            key={theme.id}
            value={theme.id}
            keywords={[theme.name]}
            onSelect={() => choose(theme)}
          >
            <span
              aria-hidden="true"
              className="flex size-4 overflow-hidden rounded-full border"
            >
              <span
                className="w-1/2"
                style={{ background: theme.palette.base }}
              />
              <span
                className="w-1/2"
                style={{ background: theme.palette.accent }}
              />
            </span>
            {theme.name}
            {theme.id === current ? <CheckIcon className="ml-auto" /> : null}
          </CommandItem>
        ))}
    </CommandGroup>
  );

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Select theme"
      description="Move through the list to try a theme; Enter keeps it."
    >
      <CommandRoot value={value} onValueChange={setValue}>
        <CommandInput placeholder="Select a theme…" />
        <CommandList>
          <CommandEmpty>No theme matches.</CommandEmpty>
          {group("light")}
          {group("dark")}
        </CommandList>
      </CommandRoot>
    </CommandDialog>
  );
}
