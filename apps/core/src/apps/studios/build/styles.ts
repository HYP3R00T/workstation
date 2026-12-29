// A studio's styles: the Tailwind classes its screens use, generated with the app's theme, so a class in a studio means
// what it means in the app; then the studio's own CSS, if it has `styles.css` beside its screens. The app's stylesheet
// only has the classes the app itself uses, so without this a studio's `text-4xl` would do nothing.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import {
  readOpen,
  realSync,
  refuseGuarded,
} from "../../../safety/fence/guard.ts";

/** Where `tailwindcss` resolves from: Core's own package. */
const BASE = fileURLToPath(new URL("../../../..", import.meta.url));
const THEME = fileURLToPath(import.meta.resolve("@workstation/ui/theme.css"));

/** The CSS for the screens in `folder` (the folder of the studio's web entry). */
export async function studioStyles(folder: string): Promise<string> {
  const own = await readOpen(join(folder, "styles.css")).catch(() => "");
  const input = [
    '@import "tailwindcss/theme.css" layer(theme);',
    '@import "tailwindcss/utilities.css" layer(utilities);',
    `@import ${JSON.stringify(THEME)};`,
    own,
  ].join("\n");
  const compiler = await compile(input, {
    base: BASE,
    from: join(folder, "styles.css"),
    onDependency: (path) => refuseGuarded(realSync(path)),
    // A stylesheet may name a plugin, which is a script that would run in Core itself.
    customJsResolver: async (id) => {
      throw new Error(`A studio's styles cannot use a plugin (${id}).`);
    },
  });
  const scanner = new Scanner({
    sources: [{ base: folder, pattern: "**/*", negated: false }],
  });
  return compiler.build(scanner.scan());
}

/** The folder a studio's web entry is in. */
export function webFolder(studioFolder: string, entry: string): string {
  return dirname(join(studioFolder, entry));
}
