// The Appearance tab: light, dark or the same as the system; which theme each uses; and your own themes, which
// you can make from any theme, edit, import, export and delete.
import {
  ACCENTS,
  type AccentChoice,
  allThemes,
  BUILTIN_THEMES,
  findTheme,
  type Theme,
  type ThemeMode,
  withAccent,
} from "@workstation/protocol/themes";
import {
  CopyIcon,
  CopyPlusIcon,
  MonitorIcon,
  MoonIcon,
  PencilIcon,
  SunIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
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
                theme={withAccent(theme, appearance.accent)}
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
      <AccentSection
        accent={appearance.accent}
        onAccent={(accent) => void preferences.set("appearance.accent", accent)}
      />
      {section("light")}
      {section("dark")}
      <section className="flex flex-col gap-2 pt-3">
        <h4 className="text-sm font-medium">Your themes</h4>
        <div className="flex flex-wrap gap-2">
          <ControlButton
            label="Copy the current theme"
            variant="outline"
            onClick={() => makeCopy(activeTheme())}
          >
            <CopyPlusIcon />
          </ControlButton>
          <ControlButton
            label="Import a theme"
            variant="outline"
            onClick={() => file.current?.click()}
          >
            <UploadIcon />
          </ControlButton>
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

/** The accent picker: the theme's own colour, a set that sits on every theme, or one of your own. */
function AccentSection({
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
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup
          aria-label="Accent colour"
          value={[custom ? "custom" : accent]}
          onValueChange={(next) => {
            const choice = next[0];
            if (choice === undefined) return;
            onAccent(choice === "custom" ? customColor : choice);
          }}
          spacing={1}
          className="flex-wrap"
        >
          {choices.map((choice) => (
            <ToggleGroupItem
              key={choice.id}
              value={choice.id}
              aria-label={choice.name}
              title={choice.name}
              className="size-8 min-w-8 rounded-full p-0 hover:bg-muted aria-pressed:bg-muted"
            >
              <Swatch color={choice.color} chosen={accent === choice.id} />
            </ToggleGroupItem>
          ))}
          <ToggleGroupItem
            value="custom"
            aria-label="Your own colour"
            title="Your own colour"
            className="size-8 min-w-8 rounded-full p-0 hover:bg-muted aria-pressed:bg-muted"
          >
            <Swatch color={shade(customColor)} chosen={custom} />
          </ToggleGroupItem>
        </ToggleGroup>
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

function Swatch({ color, chosen }: { color: string; chosen: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`size-5 rounded-full ${chosen ? "ring-2 ring-foreground ring-offset-2 ring-offset-background" : ""}`}
      style={{ backgroundColor: color }}
    />
  );
}
