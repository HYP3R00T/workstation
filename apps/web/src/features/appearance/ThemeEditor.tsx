// Editing a custom theme: its name, light or dark, the palette, corners and font. The window shows the theme while
// you edit it; Save keeps it, Cancel puts the saved one back.
import {
  PALETTE_KEYS,
  PALETTE_LABELS,
  type Theme,
  type ThemePalette,
} from "@workstation/protocol/themes";
import { DownloadIcon } from "lucide-react";
import { useEffect, useState } from "react";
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
import { previewTheme } from "@/lib/theme.ts";
import { ThemePreview } from "./ThemeCard.tsx";
import { exportTheme } from "./themes.ts";

const HEX = /^#[0-9a-f]{6}$/i;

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
  const [draft, setDraft] = useState(theme);
  useEffect(() => setDraft(theme), [theme]);
  // Show the draft on the whole window while editing.
  useEffect(() => {
    previewTheme(draft);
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
              <label htmlFor="theme-name" className="text-xs font-medium">
                Name
              </label>
              <Input
                id="theme-name"
                value={draft.name}
                maxLength={80}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
              />
            </div>
            <label className="grid gap-1">
              <span className="text-xs font-medium">Kind</span>
              <select
                value={draft.mode}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    mode: event.target.value === "light" ? "light" : "dark",
                  })
                }
                className="h-8 rounded-lg border bg-background px-2 text-sm"
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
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
                  className="size-7 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs">
                    {PALETTE_LABELS[key]}
                  </span>
                  <input
                    value={draft.palette[key]}
                    onChange={(event) => setColor(key, event.target.value)}
                    aria-label={`${PALETTE_LABELS[key]} as hex`}
                    aria-invalid={!HEX.test(draft.palette[key])}
                    spellCheck={false}
                    className="w-full bg-transparent font-mono text-[11px] text-muted-foreground outline-none aria-invalid:text-destructive"
                  />
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1">
              <span className="text-xs font-medium">
                Corners ({(draft.radius ?? 0.625).toFixed(2)} rem)
              </span>
              <input
                type="range"
                min={0}
                max={1.25}
                step={0.125}
                value={draft.radius ?? 0.625}
                onChange={(event) =>
                  setDraft({ ...draft, radius: Number(event.target.value) })
                }
              />
            </label>
            <label className="grid gap-1">
              <span className="text-xs font-medium">Font</span>
              <select
                value={draft.font ?? "geist"}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    font: event.target.value === "system" ? "system" : "geist",
                  })
                }
                className="h-8 rounded-lg border bg-background px-2 text-sm"
              >
                <option value="geist">Geist</option>
                <option value="system">The system's</option>
              </select>
            </label>
          </div>
        </div>
        <DialogFooter className="sm:justify-between">
          <Button variant="ghost" onClick={() => exportTheme(draft)}>
            <DownloadIcon />
            Export
          </Button>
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
