// The fonts Appearance offers: a handful for the interface and a few for code, every one under the SIL Open Font
// Licence, bundled with the app (Fontsource) and loaded only when chosen; and fonts the owner uploads, kept in this
// browser's IndexedDB and never sent anywhere. The choice sets two CSS variables on the root, --app-font and
// --app-mono-font, which Tailwind's font-sans and font-mono read.
import { useEffect, useSyncExternalStore } from "react";

export type FontKind = "ui" | "code";

export type FontChoice = {
  id: string;
  name: string;
  kind: FontKind;
  /** The CSS font-family list. */
  family: string;
  /** Loads its files; absent for a font that needs none. */
  load?: () => Promise<unknown>;
  /** A font the owner uploaded. */
  custom?: boolean;
};

const SANS = "ui-sans-serif, system-ui, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export const BUILTIN_FONTS: readonly FontChoice[] = [
  {
    id: "geist",
    name: "Geist",
    kind: "ui",
    family: `"Geist Variable", ${SANS}`,
  },
  {
    id: "inter",
    name: "Inter",
    kind: "ui",
    family: `"Inter Variable", ${SANS}`,
    load: () => import("@fontsource-variable/inter"),
  },
  {
    id: "ibm-plex-sans",
    name: "IBM Plex Sans",
    kind: "ui",
    family: `"IBM Plex Sans Variable", ${SANS}`,
    load: () => import("@fontsource-variable/ibm-plex-sans"),
  },
  {
    id: "source-sans-3",
    name: "Source Sans 3",
    kind: "ui",
    family: `"Source Sans 3 Variable", ${SANS}`,
    load: () => import("@fontsource-variable/source-sans-3"),
  },
  {
    id: "atkinson-hyperlegible",
    name: "Atkinson Hyperlegible",
    kind: "ui",
    family: `"Atkinson Hyperlegible Next Variable", ${SANS}`,
    load: () => import("@fontsource-variable/atkinson-hyperlegible-next"),
  },
  { id: "system", name: "System", kind: "ui", family: SANS },
  {
    id: "geist-mono",
    name: "Geist Mono",
    kind: "code",
    family: `"Geist Mono Variable", ${MONO}`,
    load: () => import("@fontsource-variable/geist-mono"),
  },
  {
    id: "jetbrains-mono",
    name: "JetBrains Mono",
    kind: "code",
    family: `"JetBrains Mono Variable", ${MONO}`,
    load: () => import("@fontsource-variable/jetbrains-mono"),
  },
  {
    id: "ibm-plex-mono",
    name: "IBM Plex Mono",
    kind: "code",
    family: `"IBM Plex Mono", ${MONO}`,
    load: () =>
      Promise.all([
        import("@fontsource/ibm-plex-mono/400.css"),
        import("@fontsource/ibm-plex-mono/600.css"),
      ]),
  },
  {
    id: "fira-code",
    name: "Fira Code",
    kind: "code",
    family: `"Fira Code Variable", ${MONO}`,
    load: () => import("@fontsource-variable/fira-code"),
  },
  { id: "system-mono", name: "System", kind: "code", family: MONO },
];

export const DEFAULT_FONT: Record<FontKind, string> = {
  ui: "geist",
  code: "geist-mono",
};

// ---- Fonts the owner uploads: kept in IndexedDB, in this browser only.

type StoredFont = {
  id: string;
  name: string;
  kind: FontKind;
  data: ArrayBuffer;
  addedAt: number;
};

const DB = "workstation-fonts";
const STORE = "fonts";
/** The largest font file accepted. */
export const MAX_FONT_BYTES = 5 * 1024 * 1024;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = act(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

let uploaded: FontChoice[] = [];
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};

/** The family name an uploaded font is registered under, so it never clashes with an installed one. */
const familyOf = (id: string) => `Workstation Upload ${id}`;
const registered = new Set<string>();

async function register(font: StoredFont): Promise<void> {
  if (registered.has(font.id)) return;
  const face = new FontFace(familyOf(font.id), font.data);
  await face.load();
  document.fonts.add(face);
  registered.add(font.id);
}

const asChoice = (font: StoredFont): FontChoice => ({
  id: `custom:${font.id}`,
  name: font.name,
  kind: font.kind,
  family: `"${familyOf(font.id)}", ${font.kind === "code" ? MONO : SANS}`,
  custom: true,
  load: () => register(font),
});

/** Reads the uploaded fonts once; later changes come from upload and remove. */
let read: Promise<void> | undefined;
function readUploaded(): Promise<void> {
  read ??= run<StoredFont[]>("readonly", (store) => store.getAll())
    .then((fonts) => {
      uploaded = fonts.sort((a, b) => a.addedAt - b.addedAt).map(asChoice);
      changed();
    })
    .catch(() => undefined);
  return read;
}

/** Adds a .woff2, .woff, .ttf or .otf file as an interface or code font; resolves to its choice id or a problem. */
export async function uploadFont(
  file: File,
  kind: FontKind,
): Promise<{ id: string } | { problem: string }> {
  if (!/\.(woff2?|ttf|otf)$/i.test(file.name))
    return { problem: "Choose a .woff2, .woff, .ttf or .otf file." };
  if (file.size > MAX_FONT_BYTES) return { problem: "That file is over 5 MB." };
  const font: StoredFont = {
    id: crypto.randomUUID().slice(0, 8),
    name: file.name.replace(/\.(woff2?|ttf|otf)$/i, "").replace(/[-_]+/g, " "),
    kind,
    data: await file.arrayBuffer(),
    addedAt: Date.now(),
  };
  try {
    await register(font);
  } catch {
    return { problem: "The browser could not read that font." };
  }
  await run("readwrite", (store) => store.put(font));
  await readUploaded();
  uploaded = [
    ...uploaded.filter((item) => item.id !== `custom:${font.id}`),
    asChoice(font),
  ];
  changed();
  return { id: `custom:${font.id}` };
}

export async function removeFont(choiceId: string): Promise<void> {
  const id = choiceId.replace(/^custom:/, "");
  await run("readwrite", (store) => store.delete(id));
  uploaded = uploaded.filter((item) => item.id !== choiceId);
  changed();
}

/** Every font of a kind: the built-in ones, then the uploaded ones. */
export function useFonts(kind: FontKind): FontChoice[] {
  const all = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      void readUploaded();
      return () => listeners.delete(listener);
    },
    () => uploaded,
  );
  return [
    ...BUILTIN_FONTS.filter((font) => font.kind === kind),
    ...all.filter((font) => font.kind === kind),
  ];
}

function find(id: string, kind: FontKind): FontChoice | undefined {
  return [...BUILTIN_FONTS, ...uploaded].find(
    (font) => font.id === id && font.kind === kind,
  );
}

/** Loads a font's files, so its card can show it. */
export function preloadFont(font: FontChoice): void {
  void font.load?.().catch(() => undefined);
}

/** Puts the chosen fonts on the root, loading their files first; an unknown choice falls back to the default. */
export function useAppliedFonts(ui: string, code: string): void {
  useEffect(() => {
    let live = true;
    const apply = async () => {
      if (ui.startsWith("custom:") || code.startsWith("custom:"))
        await readUploaded();
      const root = document.documentElement;
      for (const [kind, id, variable] of [
        ["ui", ui, "--app-font"],
        ["code", code, "--app-mono-font"],
      ] as const) {
        const font = find(id, kind) ?? find(DEFAULT_FONT[kind], kind);
        if (font === undefined) continue;
        await font.load?.().catch(() => undefined);
        if (live) root.style.setProperty(variable, font.family);
      }
    };
    void apply();
    const update = () => void apply();
    listeners.add(update);
    return () => {
      live = false;
      listeners.delete(update);
    };
  }, [ui, code]);
}
