// Bundling a studio: its Core part as one module, and its screens as one script and one style sheet.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { build, type Plugin } from "rolldown";
import { realSync, refuseGuarded } from "../fence/guard.ts";
import { PAGE_ENTRY, readPage } from "./page.ts";

/** Imports the screens may use from the app, which hands them over instead of each studio bundling its own copy. */
export const SHARED = /^(react|react-dom|@workstation\/ui|lucide-react)(\/|$)/;

/** The global a studio's screens bundle assigns itself to, which the app reads after loading it. */
function globalName(id: string): string {
  return `__workstationStudio_${id.replace(/-/g, "_")}`;
}

/** Old builds of a studio's Core part, from earlier runs of Core. Removed at start, never while Core runs. */
export async function clearBuilds(data: string): Promise<void> {
  try {
    for (const item of await readdir(data, { withFileTypes: true }))
      if (item.isDirectory())
        await rm(join(data, item.name, ".build"), {
          recursive: true,
          force: true,
        });
  } catch {}
}

/** Keeps Core's own files out of what it builds for a studio: an import may name any file. */
const outOfReach: Plugin = {
  name: "out-of-reach",
  load: {
    order: "pre",
    handler: (id) => {
      if (isAbsolute(id)) refuseGuarded(realSync(id.replace(/\?.*$/, "")));
      return null;
    },
  },
};

/** Bundles the Core part into a module of its own in `dir`, so importing it again gets the new code. */
export async function buildCore(
  folder: string,
  input: string,
  dir: string,
): Promise<string> {
  const out = await build({
    input: join(folder, input),
    cwd: folder,
    platform: "node",
    write: false,
    logLevel: "silent",
    plugins: [outOfReach],
    external: (id) =>
      id.startsWith("node:") || id === "@workstation/studio-api",
    output: { format: "esm", sourcemap: "inline" },
  });
  const code = out.output[0]?.type === "chunk" ? out.output[0].code : "";
  await mkdir(dir, { recursive: true });
  const file = join(dir, `core-${Date.now()}-${randomUUID().slice(0, 8)}.mjs`);
  await writeFile(file, code);
  return file;
}

/** Whether its screens are a web page rather than a module. */
export const isPage = (web: string): boolean => /\.html?$/i.test(web);

/** Packs a web page and all it uses into one script, with its own copy of every package. */
export async function buildPage(
  studio: string,
  folder: string,
  input: string,
): Promise<{ code: string; notes: string[] }> {
  const { plugin, notes } = await readPage(folder, input);
  const out = await build({
    input: PAGE_ENTRY,
    cwd: dirname(join(folder, input)),
    write: false,
    logLevel: "silent",
    plugins: [plugin, outOfReach],
    transform: {
      jsx: "react-jsx",
      define: {
        "process.env.NODE_ENV": '"production"',
        "import.meta.env.PROD": "true",
        "import.meta.env.DEV": "false",
        "import.meta.env.MODE": '"production"',
        "import.meta.env.BASE_URL": '"/"',
      },
    },
    output: {
      format: "iife",
      name: globalName(studio),
      exports: "named",
      codeSplitting: false,
    },
  });
  const code = out.output[0]?.type === "chunk" ? out.output[0].code : "";
  return { code, notes };
}

/** Bundles the screens into one script that takes what it shares with the app from the app. */
export async function buildWeb(
  studio: string,
  folder: string,
  input: string,
): Promise<string> {
  const out = await build({
    input: join(folder, input),
    cwd: folder,
    write: false,
    logLevel: "silent",
    plugins: [outOfReach],
    external: (id) => SHARED.test(id) || id === "@workstation/studio-api",
    transform: { jsx: "react-jsx" },
    output: {
      format: "iife",
      name: globalName(studio),
      globals: (id) => `__workstationShared[${JSON.stringify(id)}]`,
      exports: "named",
    },
  });
  const code = out.output[0]?.type === "chunk" ? out.output[0].code : "";
  return code;
}
