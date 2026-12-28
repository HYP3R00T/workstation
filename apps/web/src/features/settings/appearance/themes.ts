// Working with the owner's themes: making a custom one from another, importing, exporting.
import { checkTheme, type Theme } from "@workstation/protocol/themes";

/** An ID for a custom theme, from its name, that no other theme uses. */
export function customId(name: string, taken: readonly Theme[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "theme";
  const ids = new Set(taken.map((theme) => theme.id));
  let id = `custom-${base}`;
  for (let n = 2; ids.has(id); n++) id = `custom-${base}-${n}`;
  return id;
}

/** A custom copy of a theme, named "… copy". */
export function duplicate(theme: Theme, taken: readonly Theme[]): Theme {
  const name = `${theme.name} copy`;
  return { ...structuredClone(theme), id: customId(name, taken), name };
}

/**
 * Themes from imported JSON: one theme or a list. Each gets a fresh custom ID when its own is missing or taken.
 * Returns the themes, or what is wrong.
 */
export function importThemes(
  text: string,
  taken: readonly Theme[],
): Theme[] | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return "That is not JSON.";
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0) return "There is no theme in it.";
  const out: Theme[] = [];
  for (const item of list) {
    const raw =
      typeof item === "object" && item !== null
        ? (item as Record<string, unknown>)
        : {};
    const name = typeof raw.name === "string" ? raw.name : "Imported theme";
    const id = customId(name, [...taken, ...out]);
    const checked = checkTheme({ ...raw, id });
    if (typeof checked === "string") return checked;
    out.push(checked);
  }
  return out;
}

/** A theme as a JSON file to save. */
export function exportTheme(theme: Theme): void {
  const blob = new Blob([`${JSON.stringify(theme, null, 2)}\n`], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${theme.id.replace(/^custom-/, "")}.theme.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}
