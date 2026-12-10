// The Appearance tab: light, dark or the same as the system; which theme each uses; and your own themes, which
// you can make from any theme, edit, import, export and delete.
import {
  allThemes,
  BUILTIN_THEMES,
  type Theme,
  type ThemeMode,
} from "@workstation/protocol/themes";
import {
  CopyIcon,
  MonitorIcon,
  MoonIcon,
  PencilIcon,
  SunIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import {
  type AppearanceMode,
  activeTheme,
  appearanceFrom,
} from "@/lib/theme.ts";
import { ThemeCard } from "./ThemeCard.tsx";
import { ThemeEditor } from "./ThemeEditor.tsx";
import { duplicate, importThemes } from "./themes.ts";

function themeKey(mode: ThemeMode) {
  return mode === "light" ? "appearance.lightTheme" : "appearance.darkTheme";
}

const MODES: { id: AppearanceMode; label: string; icon: typeof SunIcon }[] = [
  { id: "system", label: "Same as the system", icon: MonitorIcon },
  { id: "light", label: "Light", icon: SunIcon },
  { id: "dark", label: "Dark", icon: MoonIcon },
];

export function AppearanceTab() {
  const preferences = usePreferences();
  const appearance = appearanceFrom(preferences.preferences?.values);
  const custom = appearance.custom;
  const [editing, setEditing] = useState<Theme>();
  const [message, setMessage] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const file = useRef<HTMLInputElement>(null);

  const saveCustom = (themes: Theme[], also: Record<string, unknown> = {}) =>
    preferences.setMany({ "appearance.customThemes": themes, ...also });

  const makeCopy = (theme: Theme) => {
    const copy = duplicate(theme, allThemes(custom));
    setEditing(copy);
  };
  const save = (theme: Theme) => {
    const exists = custom.some((item) => item.id === theme.id);
    const themes = exists
      ? custom.map((item) => (item.id === theme.id ? theme : item))
      : [...custom, theme];
    // A theme you just made becomes the one in use for its kind.
    void saveCustom(themes, exists ? {} : { [themeKey(theme.mode)]: theme.id });
    setEditing(undefined);
  };
  const remove = (theme: Theme) => {
    const key = themeKey(theme.mode);
    void saveCustom(
      custom.filter((item) => item.id !== theme.id),
      appearance[theme.mode] === theme.id ? { [key]: null } : {},
    );
    setConfirmDelete(undefined);
  };
  const onImport = async (files: FileList | null) => {
    const text = await files?.[0]?.text();
    if (file.current) file.current.value = "";
    if (text === undefined) return;
    const result = importThemes(text, allThemes(custom));
    if (typeof result === "string") {
      setMessage(`Could not import: ${result}`);
      return;
    }
    await saveCustom([...custom, ...result]);
    setMessage(`Imported ${result.map((theme) => theme.name).join(", ")}.`);
  };

  const section = (mode: ThemeMode) => {
    const themes = allThemes(custom).filter((theme) => theme.mode === mode);
    return (
      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">
          {mode === "light" ? "Light theme" : "Dark theme"}
          {appearance.mode !== "system" && appearance.mode !== mode ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              Used when the window is {mode}
            </span>
          ) : null}
        </h4>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
          {themes.map((theme) => {
            const mine = !BUILTIN_THEMES.includes(theme);
            return (
              <ThemeCard
                key={theme.id}
                theme={theme}
                custom={mine}
                selected={appearance[mode] === theme.id}
                onSelect={() => void preferences.set(themeKey(mode), theme.id)}
                actions={
                  <>
                    <IconAction
                      label="Make a copy to edit"
                      onClick={() => makeCopy(theme)}
                    >
                      <CopyIcon />
                    </IconAction>
                    {mine ? (
                      <>
                        <IconAction
                          label="Edit"
                          onClick={() => setEditing(theme)}
                        >
                          <PencilIcon />
                        </IconAction>
                        <IconAction
                          label={
                            confirmDelete === theme.id
                              ? "Click again to delete"
                              : "Delete"
                          }
                          destructive={confirmDelete === theme.id}
                          onClick={() =>
                            confirmDelete === theme.id
                              ? remove(theme)
                              : setConfirmDelete(theme.id)
                          }
                        >
                          <Trash2Icon />
                        </IconAction>
                      </>
                    ) : null}
                  </>
                }
              />
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="flex flex-col gap-6 py-2">
      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">Light or dark</h4>
        <ToggleGroup
          aria-label="Light or dark"
          value={[appearance.mode]}
          onValueChange={(next) => {
            const mode = next[0];
            if (mode !== undefined)
              void preferences.set("appearance.theme", mode);
          }}
          size="sm"
          spacing={0.5}
          className="rounded-lg bg-muted p-0.5"
        >
          {MODES.map(({ id, label, icon: Icon }) => (
            <ToggleGroupItem
              key={id}
              value={id}
              className="text-muted-foreground hover:bg-transparent aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs"
            >
              <Icon />
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </section>
      {section("light")}
      {section("dark")}
      <section className="flex flex-col gap-2 pt-3">
        <h4 className="text-sm font-medium">Your themes</h4>
        <p className="text-xs text-muted-foreground">
          Make one by copying any theme above, or import a theme file. Themes
          are kept in this browser only: export one to use it in another.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => makeCopy(activeTheme())}
          >
            <CopyIcon />
            Copy the current theme
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => file.current?.click()}
          >
            <UploadIcon />
            Import
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => void onImport(event.target.files)}
          />
        </div>
        {message !== undefined ? (
          <p role="status" className="text-xs text-muted-foreground">
            {message}
          </p>
        ) : null}
      </section>
      <ThemeEditor
        theme={editing}
        onSave={save}
        onClose={() => setEditing(undefined)}
      />
    </div>
  );
}

function IconAction({
  label,
  destructive = false,
  onClick,
  children,
}: {
  label: string;
  destructive?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={
        destructive ? "text-destructive hover:bg-destructive/10" : undefined
      }
    >
      {children}
    </Button>
  );
}
