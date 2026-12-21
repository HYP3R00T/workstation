// The text of the package's own source files, for a gallery's Code tab. Vite only (it reads the files at build time),
// so it is its own entry, "@workstation/ui/sources", and the rest of the package does not depend on it.
// A file is named by its path inside the package: "components/Folders.tsx".
// Includes all primitives (ui/*.tsx) and composite components (components/*.tsx).
const raw = import.meta.glob(["./components/*.tsx", "./ui/*.tsx"], {
  query: "?raw",
  import: "default",
}) as Record<string, () => Promise<string>>;

/** The source of one file of the package, or undefined when the package has no such file. */
export function loadUiSource(file: string): Promise<string> | undefined {
  return raw[`./${file}`]?.();
}
