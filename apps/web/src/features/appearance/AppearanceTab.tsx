// The Appearance tab, in four sections down the page, ordered so the preview beside it changes page once: Theme (light
// or dark, the accent and whether a project's colour replaces it, which theme each uses, and your own themes) and Home
// screen (its scene and greeting) show on the preview's Home; Fonts (for the interface and for code, or your own) and
// Behaviour (what opens first, text size, animations, sending, spell check and the message box's hint)
// show on its Interface page.

import type { Workspace } from "@workstation/protocol";
import {
  type SettingKey,
  settingDefinition,
} from "@workstation/protocol/settings";
import {
  allThemes,
  BUILTIN_THEMES,
  type Theme,
  type ThemeMode,
  withAccent,
} from "@workstation/protocol/themes";
import {
  ChoiceCard,
  ChoiceGrid,
  IconButton,
  Section,
  Segmented,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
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
import { SettingRow } from "@/components/settings/SettingRow.tsx";
import { here } from "@/lib/here.ts";
import {
  type AppearanceMode,
  activeTheme,
  appearanceFrom,
} from "@/lib/theme.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { AccentSection, themeKey, useShownTheme } from "./AccentSection.tsx";
import { MiniApp, tryInPreview } from "./AppearancePreview.tsx";
import { FontPicker } from "./FontPicker.tsx";
import { HomeLook } from "./HomeLook.tsx";
import {
  setReading,
  TEXT_SIZES,
  type TextSize,
  useReading,
} from "./reading.ts";
import { ThemeEditor } from "./ThemeEditor.tsx";
import { ThemePreview } from "./ThemePreview.tsx";
import { duplicate, importThemes } from "./themes.ts";
import { usePartInView } from "./use-part-in-view.ts";

const MODES: { id: AppearanceMode; label: string; icon: typeof SunIcon }[] = [
  { id: "system", label: "Same as the system", icon: MonitorIcon },
  { id: "light", label: "Light", icon: SunIcon },
  { id: "dark", label: "Dark", icon: MoonIcon },
];

export function AppearanceTab({
  workspace,
  onPersonalization,
}: {
  /** For the greeting's preview: the nickname and the assistant's name. */
  workspace?: Workspace | undefined;
  /** Opens Personalization, where the nickname is changed. */
  onPersonalization?: () => void;
}) {
  const preferences = usePreferences();
  const appearance = appearanceFrom(preferences.preferences?.values);
  const custom = appearance.custom;
  const [editing, setEditing] = useState<Theme>();
  const [message, setMessage] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const shown = useShownTheme();
  const { part, track } = usePartInView();
  const preview = (
    <MiniApp
      theme={shown}
      part={part}
      nickname={workspace?.personalization?.nickname}
      assistant={workspace?.profile.name ?? "Athena"}
    />
  );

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
        <ChoiceGrid
          label={mode === "light" ? "Light theme" : "Dark theme"}
          min={150}
        >
          {themes.map((theme) => {
            const mine = !BUILTIN_THEMES.includes(theme);
            return (
              <div
                key={theme.id}
                className="contents"
                onPointerEnter={() =>
                  tryInPreview({
                    theme: withAccent(theme, appearance.accent),
                  })
                }
                onPointerLeave={() => tryInPreview({})}
              >
                <ChoiceCard
                  name={theme.name}
                  {...(mine ? { detail: "Yours" } : {})}
                  preview={
                    <ThemePreview
                      theme={withAccent(theme, appearance.accent)}
                    />
                  }
                  chosen={appearance[mode] === theme.id}
                  onChoose={() =>
                    void preferences.set(themeKey(mode), theme.id)
                  }
                  actions={
                    <>
                      <IconButton
                        label="Make a copy to edit"
                        onClick={() => makeCopy(theme)}
                      >
                        <CopyIcon />
                      </IconButton>
                      {mine ? (
                        <>
                          <IconButton
                            label="Edit"
                            onClick={() => setEditing(theme)}
                          >
                            <PencilIcon />
                          </IconButton>
                          <IconButton
                            label={
                              confirmDelete === theme.id
                                ? "Click again to delete"
                                : "Delete"
                            }
                            danger={confirmDelete === theme.id}
                            onClick={() =>
                              confirmDelete === theme.id
                                ? remove(theme)
                                : setConfirmDelete(theme.id)
                            }
                          >
                            <Trash2Icon />
                          </IconButton>
                        </>
                      ) : null}
                    </>
                  }
                />
              </div>
            );
          })}
        </ChoiceGrid>
      </section>
    );
  };

  return (
    <div className="grid gap-10 py-2 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)] 2xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-12">
        {/* On a narrow window there is no room beside the page: the preview leads it. */}
        <div className="h-[32rem] lg:hidden">{preview}</div>
        <div ref={track("theme")} className="flex flex-col gap-4">
          <Section
            title="Theme"
            info="Colours for the whole app: light or dark, the accent, and the theme each one uses."
          >
            <section className="flex flex-col gap-2">
              <h4 className="text-sm font-medium">Light or dark</h4>
              <Segmented
                label="Light or dark"
                value={appearance.mode}
                options={MODES.map(({ id, label, icon: Icon }) => ({
                  value: id,
                  label,
                  icon: <Icon />,
                }))}
                onChange={(mode) =>
                  void preferences.set("appearance.theme", mode)
                }
              />
            </section>
            <AccentSection
              accent={appearance.accent}
              onAccent={(accent) =>
                void preferences.set("appearance.accent", accent)
              }
            />
            <SettingsGroup>
              <SettingRowFor settingKey="appearance.projectAccent" />
            </SettingsGroup>
            {section("light")}
            {section("dark")}
            <section className="flex flex-col gap-2 pt-3">
              <h4 className="text-sm font-medium">Your themes</h4>
              <div className="flex flex-wrap gap-2">
                <IconButton
                  label="Copy the current theme"
                  variant="outline"
                  onClick={() => makeCopy(activeTheme())}
                >
                  <CopyPlusIcon />
                </IconButton>
                <IconButton
                  label="Import a theme"
                  variant="outline"
                  onClick={() => file.current?.click()}
                >
                  <UploadIcon />
                </IconButton>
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
          </Section>
        </div>
        <div ref={track("home")} className="flex flex-col gap-4">
          <Section
            title="Home screen"
            info="The scene behind Home and the line that greets you. Home's cards are under Customize on Home."
          >
            <HomeLook
              nickname={workspace?.personalization?.nickname}
              onPersonalization={onPersonalization}
            />
          </Section>
        </div>
        <div ref={track("fonts")} className="flex flex-col gap-4">
          <Section
            title="Fonts"
            info={`A handful of fonts that read well, or your own. Font files you upload stay in ${here}.`}
          >
            <FontPicker />
          </Section>
        </div>
        <div ref={track("reading")} className="flex flex-col gap-4">
          <Section
            title="Behaviour"
            info="What opens first, how conversations read, how you type, and how much moves on screen."
          >
            <SettingsGroup>
              <SettingRowFor settingKey="appearance.openAtStart" />
              <ReadingRows />
              <SettingRowFor settingKey="appearance.sendWith" />
              <SettingRowFor settingKey="appearance.spellCheck" />
              <SettingRowFor settingKey="appearance.composerHint" />
            </SettingsGroup>
          </Section>
        </div>
      </div>
      {/* The preview stays in view beside the page and follows the section being read. */}
      <aside aria-label="Preview" className="hidden lg:block">
        {/* As tall as the window, so its pages scroll inside it like the real ones. */}
        {/* Sticks where it starts, below the page's top padding, so it never moves when scrolling begins. */}
        <div className="sticky top-6 h-[calc(100svh-7.5rem)] min-h-[30rem]">
          {preview}
        </div>
      </aside>
      <ThemeEditor
        theme={editing}
        onSave={save}
        onClose={() => setEditing(undefined)}
      />
    </div>
  );
}

/** The size of conversation text and how much moves. */
function ReadingRows() {
  const reading = useReading();
  return (
    <>
      <SettingsRow label="Chat text size" info="Messages and the message box.">
        <Segmented
          label="Chat text size"
          value={String(reading.textSize)}
          options={TEXT_SIZES.map((size) => ({
            value: String(size),
            label: String(size),
          }))}
          onChange={(size) =>
            setReading({ textSize: Number(size) as TextSize })
          }
        />
      </SettingsRow>
      <SettingsRow
        label="Animations"
        info="Spinners, the face's eyes, panels sliding, the scene's fade."
      >
        <Segmented
          label="Animations"
          value={reading.motion}
          options={[
            { value: "full", label: "Full" },
            { value: "reduced", label: "Reduced" },
          ]}
          onChange={(motion) => setReading({ motion })}
        />
      </SettingsRow>
    </>
  );
}

/** A declared setting by its key, drawn as its row. */
function SettingRowFor({ settingKey }: { settingKey: SettingKey }) {
  const setting = settingDefinition(settingKey);
  return setting === undefined ? null : <SettingRow setting={setting} />;
}
