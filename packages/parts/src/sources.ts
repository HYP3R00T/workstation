// The text of the parts' own source files, for the gallery's Code tab. Vite only: it reads the files at build time.
const raw = import.meta.glob("./*.tsx", {
  query: "?raw",
  import: "default",
}) as Record<string, () => Promise<string>>;

/** The source of one part's file, such as "board.tsx". */
export const loadPartSource = (file: string): Promise<string> | undefined =>
  raw[`./${file}`]?.();
