// The text of the source file a gallery entry points at. The shared package gives its own files by name
// ("components/Folders.tsx"); the app's are read here at build time, by path inside apps/web/src.
import { loadPartSource } from "@workstation/parts/sources";
import { loadUiSource } from "@workstation/ui/sources";
import type { GalleryEntry } from "./registry.tsx";

const raw = import.meta.glob(
  ["../../components/*.tsx", "../../features/**/*.tsx"],
  {
    query: "?raw",
    import: "default",
  },
) as Record<string, () => Promise<string>>;

export function loadSource(
  file: string,
  from: GalleryEntry["from"],
): Promise<string> {
  const text =
    from === "@workstation/ui"
      ? loadUiSource(file)
      : from === "@workstation/parts"
        ? loadPartSource(file)
        : raw[`../../${file}`]?.();
  return (
    text ?? Promise.resolve(`// ${file} is not in the gallery's source list.`)
  );
}
