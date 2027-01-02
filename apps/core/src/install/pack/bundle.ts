// Core as plain JavaScript: each program Core consists of, what they share in files between them, and every package in
// those but the few with compiled parts. Node runs it with far less memory than the source.
//
// The source lies beside it in the package, and files are found from there as before: `import.meta.url` goes on naming
// the source file it is written in. Only what is run is different: `new URL("./runner.ts", import.meta.url)` leads to
// that program's bundle. What a package finds in a way not known here, as a new pi may, stops the build.
import { createRequire } from "node:module";
import { basename, dirname, join, relative } from "node:path";
import { build, type Plugin } from "rolldown";

/** The programs that Core consists of, by the name of their bundle. */
const PROGRAMS: Readonly<Record<string, string>> = {
  main: "apps/core/src/main.ts",
  workstation: "apps/core/src/cli/workstation.ts",
  update: "apps/core/src/cli/update.ts",
  backup: "apps/core/src/cli/backup.ts",
  builder: "apps/core/src/apps/studios/build/builder.ts",
  widgets: "apps/core/src/apps/widgets/compiler.ts",
  runner: "apps/core/src/apps/studios/inside/runner.ts",
  watchdog: "apps/core/src/apps/studios/inside/watchdog.ts",
  documents: "apps/core/src/computer/files/documents/worker.ts",
  sound: "apps/core/src/safety/fence/sound-filter.ts",
  speech: "apps/core/src/models/media/speech-process.ts",
  merge: "apps/core/src/cli/merge-dev.ts",
};

/** The packages that stay as they are, because they have compiled parts or look for files of their own. */
export const WHOLE = [
  "node-pty",
  "unpdf",
  "rolldown",
  "@astrojs/compiler-rs",
  "@astrojs/runtime",
  "@tailwindcss/node",
  "@tailwindcss/oxide",
  "tailwindcss",
  "transcribe-cpp",
];

/** The folder of the bundles in the package. */
export const BUNDLES = "core";

const inPackage = (path: string) => path.includes("/node_modules/");

/** The path of a package's file from `node_modules` on, without pnpm's folders. */
const shortPath = (path: string) =>
  join("node_modules", path.slice(path.lastIndexOf("/node_modules/") + 14));

/** Bundles the source in `source` into `into`. Gives the files of packages that it reads: where they are, and go. */
export async function bundle(
  source: string,
  into: string,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const input = Object.fromEntries(
    Object.entries(PROGRAMS).map(([name, path]) => [name, join(source, path)]),
  );
  /** Where a file is, seen from a bundle. */
  const seen = (path: string) => {
    const at = inPackage(path) ? shortPath(path) : relative(source, path);
    if (inPackage(path)) files.set(path, at);
    return `new URL(${JSON.stringify(relative(BUNDLES, at))}, import.meta.url)`;
  };
  const placed: Plugin = {
    name: "placed",
    // The lists of models are most of pi's code: read as data they take a third of the memory.
    load: {
      filter: { id: /\/pi-ai\/dist\/providers\/data\/.*\.json$/ },
      handler: (path) => ({
        code: `import { readFileSync } from "node:fs";
export default JSON.parse(readFileSync(${seen(path).replace("meta.url", "meta.HERE")}, "utf8"));`,
        moduleType: "js",
      }),
    },
    // One letter outside Latin-1 makes the engine keep all of the text in twice the size.
    renderChunk: (code) => ({
      code: code.replaceAll(
        /[^\0-\xff]/g,
        (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`,
      ),
    }),
    transform: {
      order: "pre",
      filter: { code: /import\.meta\.|importNodeOnlyApi/ },
      handler(code, id) {
        const path = id.replace(/\?.*$/, "");
        const to = (name: string) => join(dirname(path), name);
        /** The bundle of a program; pi's workers join the list here. */
        const program = (file: string) => {
          const known = Object.entries(input).find(([, at]) => at === file);
          const name =
            known?.[0] ??
            `${basename(dirname(file))}-${basename(file).replace(/\.js$/, "")}`;
          if (known === undefined) {
            if (!inPackage(file)) throw new Error(`${file} is no program.`);
            input[name] = file;
            this.emitFile({ type: "chunk", id: file, fileName: `${name}.js` });
          }
          return `new URL("./${name}.js", import.meta.HERE)`;
        };
        let out = code
          .replaceAll(
            /new URL\(\s*"(\.[^"]+\.ts)",\s*import\.meta\.url,?\s*\)/g,
            (_, name: string) => program(to(name)),
          )
          .replaceAll(
            /new URL\(import\.meta\.url\.endsWith\("\.ts"\) \? "[^"]+" : "([^"]+)", import\.meta\.url\)/g,
            (_, name: string) => program(to(name)),
          )
          .replaceAll(
            /createRequire\(import\.meta\.url\)\.resolve\("([^"]+)"\)/g,
            (_, name: string) =>
              `${seen(createRequire(path).resolve(name)).replace("meta.url", "meta.HERE")}.pathname`,
          )
          .replaceAll(
            /import\.meta\.resolve\(\s*"([^"]+)",?\s*\)/g,
            (whole, name: string) =>
              inPackage(path)
                ? whole
                : `${seen(createRequire(path).resolve(name)).replace("meta.url", "meta.HERE")}.href`,
          )
          // What pi hides from bundlers for browsers.
          .replaceAll(
            /\b(?:importOAuthModule|importNodeOnlyApi)\("(\.\/[^"]+)\.ts"\)/g,
            (_, name: string) => `import("${name}.js")`,
          )
          .replaceAll(
            /createRequire\(import\.meta\.url\)\("node:/g,
            'createRequire(import.meta.HERE)("node:',
          );
        if (!inPackage(path))
          out = out.replaceAll(
            "import.meta.url",
            `${seen(path).replace("meta.url", "meta.HERE")}.href`,
          );
        else if (
          /import\.meta\.url/.test(
            out.replaceAll(
              /const (importOAuthModule|importNodeOnlyApi) = [\s\S]*?\n};/g,
              "",
            ),
          )
        )
          throw new Error(`${path} finds a file in a way that is not known.`);
        return out.replaceAll("import.meta.HERE", "import.meta.url");
      },
    },
  };
  await build({
    input,
    cwd: source,
    platform: "node",
    logLevel: "warn",
    plugins: [placed],
    external: (id) =>
      WHOLE.some((name) => id === name || id.startsWith(`${name}/`)),
    transform: { target: "node26" },
    output: {
      dir: into,
      format: "esm",
      entryFileNames: "[name].js",
      chunkFileNames: "[name]-[hash].js",
      minify: { compress: false, mangle: false, codegen: true },
    },
  });
  return files;
}
