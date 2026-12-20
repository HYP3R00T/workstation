// Appearance › Fonts: a card for each interface font and each code font, drawn in that font, and a way to add your
// own. An uploaded font stays in this browser; its card has a remove button.
import {
  ChoiceCard,
  ChoiceGrid,
  IconButton,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { Trash2Icon, UploadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import {
  DEFAULT_FONT,
  type FontChoice,
  type FontKind,
  preloadFont,
  removeFont,
  uploadFont,
  useFonts,
} from "./fonts.ts";

const KEYS = { ui: "appearance.uiFont", code: "appearance.codeFont" } as const;

export function FontPicker() {
  const [kind, setKind] = useState<FontKind>("ui");
  const [message, setMessage] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const preferences = usePreferences();
  const onFile = async (files: FileList | null) => {
    const chosen = files?.[0];
    if (file.current) file.current.value = "";
    if (chosen === undefined) return;
    const result = await uploadFont(chosen, kind);
    if ("problem" in result) return setMessage(result.problem);
    setMessage(undefined);
    await preferences.set(KEYS[kind], result.id);
  };
  return (
    <div className="flex flex-col gap-5">
      <FontKindGrid kind="ui" />
      <FontKindGrid kind="code" />
      <div className="flex flex-wrap items-center gap-3">
        <ToggleGroup
          variant="segmented"
          aria-label="Upload a font for"
          value={[kind]}
          onValueChange={(values) => {
            const next = values[0];
            if (next !== undefined) setKind(next as FontKind);
          }}
        >
          {[
            { value: "ui", label: "Interface" },
            { value: "code", label: "Code" },
          ].map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <IconButton
          label="Upload a font (.woff2, .woff, .ttf or .otf, up to 5 MB)"
          variant="outline"
          onClick={() => file.current?.click()}
        >
          <UploadIcon />
        </IconButton>
        <input
          ref={file}
          type="file"
          accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
          className="hidden"
          onChange={(event) => void onFile(event.target.files)}
        />
        <span className="text-xs text-muted-foreground">
          It shows up as a card above, for the interface or for code.
        </span>
      </div>
      {message === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {message}
        </p>
      )}
    </div>
  );
}

function FontKindGrid({ kind }: { kind: FontKind }) {
  const preferences = usePreferences();
  const fonts = useFonts(kind);
  const key = KEYS[kind];
  const chosen = String(preferences.value(key) ?? DEFAULT_FONT[kind]);
  // Each card draws in its own font, so the files are loaded while the page is open.
  useEffect(() => {
    for (const font of fonts) preloadFont(font);
  }, [fonts]);
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">
        {kind === "ui" ? "Interface" : "Code"}
      </h4>
      <ChoiceGrid
        label={kind === "ui" ? "Interface font" : "Code font"}
        min={170}
      >
        {fonts.map((font) => (
          <ChoiceCard
            key={font.id}
            name={font.name}
            {...(font.custom === true ? { detail: "Yours" } : {})}
            chosen={chosen === font.id}
            onChoose={() => void preferences.set(key, font.id)}
            preview={
              <span className="flex min-h-14 items-center px-1.5">
                <FontSample font={font} />
              </span>
            }
            {...(font.custom === true
              ? {
                  actions: (
                    <IconButton
                      danger
                      label="Remove this font"
                      onClick={() => {
                        void removeFont(font.id);
                        if (chosen === font.id) void preferences.set(key, null);
                      }}
                    >
                      <Trash2Icon />
                    </IconButton>
                  ),
                }
              : {})}
          />
        ))}
      </ChoiceGrid>
    </section>
  );
}

function FontSample({ font }: { font: FontChoice }) {
  if (font.kind === "code")
    return (
      <pre
        aria-hidden="true"
        className="text-xs leading-snug"
        style={{ fontFamily: font.family }}
      >
        {"{ ok: true } => 0O1lI"}
      </pre>
    );
  return (
    <span
      aria-hidden="true"
      className="flex items-baseline gap-2"
      style={{ fontFamily: font.family }}
    >
      <span className="text-2xl">Aa</span>
      <span className="truncate text-xs text-muted-foreground">
        Review the pull request
      </span>
    </span>
  );
}
