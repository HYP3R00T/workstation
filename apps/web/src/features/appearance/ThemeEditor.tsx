// Editing a custom theme: its name, light or dark, the palette, corners and font. The window shows the theme while
// you edit it; Save keeps it, Cancel puts the saved one back.
import {
  PALETTE_KEYS,
  PALETTE_LABELS,
  STATUS_DEFAULTS,
  type Theme,
  type ThemePalette,
} from "@workstation/protocol/themes";
import { DownloadIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Slider } from "@/components/ui/slider.tsx";
import { previewTheme } from "@/lib/theme.ts";
import { ThemePreview } from "./ThemeCard.tsx";
import { exportTheme } from "./themes.ts";

const HEX = /^#[0-9a-f]{6}$/i;

/** A theme saved before status colours existed gets its mode's defaults, so every colour can be edited. */
function withStatus(theme: Theme | undefined): Theme | undefined {
  return theme === undefined
    ? undefined
    : {
        ...theme,
        palette: { ...STATUS_DEFAULTS[theme.mode], ...theme.palette },
      };
}

export function ThemeEditor({
  theme,
  onSave,
  onClose,
}: {
  /** The theme being edited; undefined closes the editor. */
  theme: Theme | undefined;
  onSave: (theme: Theme) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => withStatus(theme));
  useEffect(() => setDraft(withStatus(theme)), [theme]);
  // Show the draft on the whole window while editing.
  useEffect(() => {
    previewTheme(draft, { ownAccent: true });
    return () => previewTheme(undefined);
  }, [draft]);
  if (draft === undefined) return null;

  const setColor = (key: keyof ThemePalette, value: string) =>
    setDraft({ ...draft, palette: { ...draft.palette, [key]: value } });
  const valid =
    draft.name.trim() !== "" &&
    PALETTE_KEYS.every((key) => HEX.test(draft.palette[key]));

  return (
    <Dialog
      open={theme !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit theme</DialogTitle>
          <DialogDescription>
            The window shows your changes as you make them.
          </DialogDescription>
        </DialogHeader>
        <ThemePreview theme={draft} />
        <div className="grid gap-3 text-sm">
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <div className="grid gap-1">
              <Label htmlFor="theme-name" className="text-xs">
                Name
              </Label>
              <Input
                id="theme-name"
                value={draft.name}
                maxLength={80}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="theme-kind" className="text-xs">
                Kind
              </Label>
              <Select
                items={[
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ]}
                value={draft.mode}
                onValueChange={(next) =>
                  setDraft({
                    ...draft,
                    mode: next === "light" ? "light" : "dark",
                  })
                }
              >
                <SelectTrigger id="theme-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">Light</SelectItem>
                  <SelectItem value="dark">Dark</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <fieldset className="grid grid-cols-2 gap-x-3 gap-y-2">
            <legend className="mb-1 text-xs font-medium">Colours</legend>
            {PALETTE_KEYS.map((key) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="color"
                  value={
                    HEX.test(draft.palette[key])
                      ? draft.palette[key]
                      : "#000000"
                  }
                  onChange={(event) => setColor(key, event.target.value)}
                  aria-label={PALETTE_LABELS[key]}
                  // No colour well in shadcn/ui: the browser's, framed in the theme's own colours.
                  className="size-7 shrink-0 cursor-pointer rounded-md bg-muted p-0.5"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs">
                    {PALETTE_LABELS[key]}
                  </span>
                  <Input
                    value={draft.palette[key]}
                    onChange={(event) => setColor(key, event.target.value)}
                    aria-label={`${PALETTE_LABELS[key]} as hex`}
                    aria-invalid={!HEX.test(draft.palette[key])}
                    spellCheck={false}
                    className="h-6 px-1.5 font-mono text-[11px] md:text-[11px]"
                  />
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <Label htmlFor="theme-radius" className="text-xs">
                Corners ({(draft.radius ?? 0.625).toFixed(2)} rem)
              </Label>
              <Slider
                id="theme-radius"
                className="py-2"
                min={0}
                max={1.25}
                step={0.125}
                value={draft.radius ?? 0.625}
                onValueChange={(next) =>
                  setDraft({
                    ...draft,
                    radius: Array.isArray(next) ? (next[0] ?? 0) : next,
                  })
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="theme-font" className="text-xs">
                Font
              </Label>
              <Select
                items={[
                  { value: "geist", label: "Geist" },
                  { value: "system", label: "The system's" },
                ]}
                value={draft.font ?? "geist"}
                onValueChange={(next) =>
                  setDraft({
                    ...draft,
                    font: next === "system" ? "system" : "geist",
                  })
                }
              >
                <SelectTrigger id="theme-font" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="geist">Geist</SelectItem>
                  <SelectItem value="system">The system's</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        <DialogFooter className="sm:justify-between">
          <ControlButton
            label="Export the theme"
            onClick={() => exportTheme(draft)}
          >
            <DownloadIcon />
          </ControlButton>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!valid} onClick={() => onSave(draft)}>
              Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
