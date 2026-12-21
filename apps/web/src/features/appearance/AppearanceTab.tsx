// The Appearance tab, in four sections down the page, ordered so the preview beside it changes page once: Theme (light
// or dark, the accent and whether a project's colour replaces it, which theme each uses, and your own themes) and Home
// screen (its scene and greeting) show on the preview's Home; Fonts (for the interface and for code, or your own) and
// Behaviour (what opens first, text size, animations, sending, spell check, the message box's hint, and what is
// coming) show on its Interface page.

import type { Workspace } from "@workstation/protocol";
import {
  type SettingKey,
  settingDefinition,
} from "@workstation/protocol/settings";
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
  ChoiceCard,
  ChoiceGrid,
  ColorChoice,
  ComingSoonRow,
  IconButton,
  PickerGroup,
  Section,
  SettingsGroup,
  SettingsRow,
  ToggleGroup,
  ToggleGroupItem,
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
import {
  type ReactNode,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { SettingRow } from "@/features/preferences/SettingRow.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import {
  type AppearanceMode,
  activeTheme,
  appearanceFrom,
  onThemeChange,
} from "@/lib/theme.ts";
import {
  MiniApp,
  type PreviewPart,
  tryInPreview,
} from "./AppearancePreview.tsx";
import { FontPicker } from "./FontPicker.tsx";
import { HomeLook } from "./HomeLook.tsx";
import {
  type Motion,
  setReading,
  TEXT_SIZES,
  type TextSize,
  useReading,
} from "./reading.ts";
import { ThemeEditor } from "./ThemeEditor.tsx";
import { ThemePreview } from "./ThemePreview.tsx";
import { duplicate, importThemes } from "./themes.ts";

function themeKey(mode: ThemeMode) {
  return mode === "light" ? "appearance.lightTheme" : "appearance.darkTheme";
}

const MODES: { id: AppearanceMode; label: string; icon: typeof SunIcon }[] = [
  { id: "system", label: "Same as the system", icon: MonitorIcon },
  { id: "light", label: "Light", icon: SunIcon },
  { id: "dark", label: "Dark", icon: MoonIcon },
];

export function AppearanceTab({
  more,
  workspace,
  onPersonalization,
}: {
  more?: ReactNode;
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
              <ToggleGroup
                variant="segmented"
                aria-label="Light or dark"
                value={[appearance.mode]}
                onValueChange={(next) => {
                  const mode = next[0];
                  if (mode !== undefined)
                    void preferences.set("appearance.theme", mode);
                }}
              >
                {MODES.map(({ id, label, icon: Icon }) => ({
                  value: id,
                  label,
                  icon: <Icon />,
                })).map((option) => (
                  <ToggleGroupItem key={option.value} value={option.value}>
                    {option.icon}
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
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
            info="A handful of fonts that read well, or your own. Font files you upload stay in this browser."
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
              {more}
              <ComingSoonRow
                label="Voice dictation"
                info="Speak instead of typing. Off by default: tools like Wispr Flow, Handy or Hex already type into any field."
                about="Local speech to text with Parakeet (downloaded once), or a cloud service with your own key."
                preview={
                  <ToggleGroup
                    variant="segmented"
                    aria-label="Voice dictation engine"
                    value={["local"]}
                  >
                    {[
                      { value: "local", label: "Local" },
                      { value: "cloud", label: "Cloud" },
                    ].map((option) => (
                      <ToggleGroupItem key={option.value} value={option.value}>
                        {option.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                }
              />
              <ComingSoonRow
                label="Diff markers"
                info="Marks for added and removed lines in the coming Changes panel, beside a conversation."
                preview={
                  <ToggleGroup
                    variant="segmented"
                    aria-label="Diff markers"
                    value={["bars"]}
                  >
                    {[
                      { value: "bars", label: "Bars" },
                      { value: "signs", label: "+ and −" },
                    ].map((option) => (
                      <ToggleGroupItem key={option.value} value={option.value}>
                        {option.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                }
              />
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
        <ToggleGroup
          variant="segmented"
          aria-label="Chat text size"
          value={[String(reading.textSize)]}
          onValueChange={(next) => {
            const size = next[0];
            if (size !== undefined)
              setReading({ textSize: Number(size) as TextSize });
          }}
        >
          {TEXT_SIZES.map((size) => ({
            value: String(size),
            label: String(size),
          })).map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingsRow>
      <SettingsRow
        label="Animations"
        info="Spinners, the face's eyes, panels sliding, the scene's fade."
      >
        <ToggleGroup
          variant="segmented"
          aria-label="Animations"
          value={[reading.motion]}
          onValueChange={(next) => {
            const motion = next[0];
            if (motion !== undefined) setReading({ motion: motion as Motion });
          }}
        >
          {[
            { value: "full", label: "Full" },
            { value: "reduced", label: "Reduced" },
          ].map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingsRow>
    </>
  );
}

/** A declared setting by its key, drawn as its row. */
function SettingRowFor({ settingKey }: { settingKey: SettingKey }) {
  const setting = settingDefinition(settingKey);
  return setting === undefined ? null : <SettingRow setting={setting} />;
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
function useShownTheme(): Theme {
  const [, changed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => onThemeChange(changed), []);
  return activeTheme();
}

/** Which section is in the middle band of the window, for the preview to follow; `track` marks each one. */
function usePartInView() {
  const [part, setPart] = useState<PreviewPart>("theme");
  const parts = useRef(new Map<PreviewPart, HTMLElement>());
  useEffect(() => {
    const first = parts.current.values().next().value;
    const scroller = first === undefined ? null : scrollerOf(first);
    if (scroller === null) return;
    // The last section whose top has passed the upper third of the page is the one being read; at the very bottom,
    // the last section, however short.
    const pick = () => {
      const view = scroller.getBoundingClientRect();
      const line = view.top + view.height / 3;
      const atEnd =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      let found: PreviewPart = "theme";
      let highest = Number.NEGATIVE_INFINITY;
      for (const [id, element] of parts.current) {
        const top = element.getBoundingClientRect().top;
        if ((atEnd || top <= line) && top > highest) {
          highest = top;
          found = id;
        }
      }
      setPart(found);
    };
    pick();
    scroller.addEventListener("scroll", pick, { passive: true });
    return () => scroller.removeEventListener("scroll", pick);
  }, []);
  // Leaving the page while resting on a card leaves nothing tried.
  useEffect(() => () => tryInPreview({}), []);
  const track = useCallback(
    (id: PreviewPart) => (element: HTMLDivElement | null) => {
      if (element !== null) parts.current.set(id, element);
    },
    [],
  );
  return { part, track };
}

/** The nearest element around this one that scrolls. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    const overflow = getComputedStyle(at).overflowY;
    if (overflow === "auto" || overflow === "scroll") return at;
  }
  return null;
}
