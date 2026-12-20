// Appearance › Fonts: a card for each interface font and each code font, drawn in that font, and a way to add your
// own as the last card. An uploaded font stays in this browser; its card has a remove button. Resting on a card tries it
// in the preview beside the page.
import { ChoiceCard, ChoiceGrid, IconButton } from "@workstation/ui";
import { Trash2Icon, UploadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { tryInPreview } from "./AppearancePreview.tsx";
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
  const [message, setMessage] = useState<string>();
  return (
    <div className="flex flex-col gap-5">
      <FontKindGrid kind="ui" onProblem={setMessage} />
      <FontKindGrid kind="code" onProblem={setMessage} />
      {message === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {message}
        </p>
      )}
    </div>
  );
}

function FontKindGrid({
  kind,
  onProblem,
}: {
  kind: FontKind;
  onProblem: (problem: string | undefined) => void;
}) {
  const preferences = usePreferences();
  const fonts = useFonts(kind);
  const key = KEYS[kind];
  const chosen = String(preferences.value(key) ?? DEFAULT_FONT[kind]);
  const file = useRef<HTMLInputElement>(null);
  const onFile = async (files: FileList | null) => {
    const picked = files?.[0];
    if (file.current) file.current.value = "";
    if (picked === undefined) return;
    const result = await uploadFont(picked, kind);
    if ("problem" in result) return onProblem(result.problem);
    onProblem(undefined);
    await preferences.set(key, result.id);
  };
  // Each card draws in its own font, so the files are loaded while the page is open.
  useEffect(() => {
    for (const font of fonts) preloadFont(font);
  }, [fonts]);
  // Leaving the page while resting on a card leaves nothing tried.
  useEffect(() => () => tryInPreview({}), []);
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-sm font-medium">
        {kind === "ui" ? "Interface" : "Code"}
      </h4>
      <ChoiceGrid
        label={kind === "ui" ? "Interface font" : "Code font"}
        min={150}
      >
        {fonts.map((font) => (
          <div
            key={font.id}
            className="contents"
            onPointerEnter={() => tryInPreview({ font })}
            onPointerLeave={() => tryInPreview({})}
          >
            <ChoiceCard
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
                          if (chosen === font.id)
                            void preferences.set(key, null);
                        }}
                      >
                        <Trash2Icon />
                      </IconButton>
                    ),
                  }
                : {})}
            />
          </div>
        ))}
        <ChoiceCard
          name="Your own"
          detail=".woff2, .woff, .ttf, .otf"
          chosen={false}
          onChoose={() => file.current?.click()}
          preview={
            <span className="grid min-h-14 place-items-center text-muted-foreground">
              <UploadIcon className="size-4" />
            </span>
          }
        />
      </ChoiceGrid>
      <input
        ref={file}
        type="file"
        accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
        className="hidden"
        onChange={(event) => void onFile(event.target.files)}
      />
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
