// Keeps the code easy to find and follow: files stay small, no files import each other in a circle, and folders depend
// one way. When a rule fails, split the file by topic or move the shared part down a layer; do not raise the limit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { test } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const MAX_LINES = 600;
/** Long because they are one list or drawing, or are put into other pages as one piece (in-page.js). */
const LONG = new Set([
  "apps/web/src/features/window/gallery/examples.tsx",
  "apps/web/src/features/pages/home/pixel-city.ts",
  "packages/protocol/src/in-page/in-page.js",
  "packages/protocol/src/settings/themes.ts",
]);

const sources = (...kinds: string[]) =>
  execFileSync("git", ["ls-files", "-co", "--exclude-standard", ...kinds], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (file) =>
        file !== "" && !file.includes(".test.") && existsSync(join(ROOT, file)),
    );
const files = sources("*.ts", "*.tsx");
const scripts = sources("*.js", "*.jsx", "*.mjs", "*.cjs");
const text = new Map(
  [...files, ...scripts].map((file) => [
    file,
    readFileSync(join(ROOT, file), "utf8"),
  ]),
);

const WEB = "apps/web/src/";
const CORE = "apps/core/src/";
/** Core's groups, each of which uses only those before it (docs/develop/code-map.md). */
const GROUPS = [
  "base",
  "safety",
  "computer",
  "models",
  "install",
  "agent",
  "conversation",
  "apps",
  "http",
  "start",
  "cli",
];
/** These are one folder; the other groups hold folders. */
const SINGLE = new Set(["conversation", "http", "start", "cli"]);
const groupOf = (path: string) =>
  GROUPS.find((group) => path.startsWith(`${group}/`));
/** The folder of Core that a file is in: `base/storage`, `conversation`. */
const folderOf = (path: string) =>
  path
    .split("/")
    .slice(0, SINGLE.has(groupOf(path) ?? "") ? 1 : 2)
    .join("/");

function importsOf(file: string, types: boolean): string[] {
  const found: string[] = [];
  for (const [, type, names = "", from = ""] of (text.get(file) ?? "").matchAll(
    /^(?:import|export)\s+(type\s+)?([^;"]*?)\s*from\s+"([^"]+)";/gm,
  )) {
    const onlyTypes =
      type !== undefined ||
      (names.startsWith("{") &&
        names
          .replace(/[{}]/g, "")
          .split(",")
          .every(
            (name) => name.trim() === "" || name.trim().startsWith("type "),
          ));
    if (onlyTypes && !types) continue;
    const path = from.startsWith("@/")
      ? WEB + from.slice(2)
      : from.startsWith(".")
        ? normalize(join(dirname(file), from))
        : undefined;
    if (path !== undefined && text.has(path)) found.push(path);
  }
  return found;
}

/** The groups of things that reach each other, each a circle. */
function circles(graph: Map<string, Set<string>>): string[][] {
  const reach = (from: string) => {
    const seen = new Set<string>();
    const todo = [...(graph.get(from) ?? [])];
    for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      todo.push(...(graph.get(next) ?? []));
    }
    return seen;
  };
  const reached = new Map([...graph.keys()].map((key) => [key, reach(key)]));
  const done = new Set<string>();
  const found: string[][] = [];
  for (const [key, seen] of reached) {
    if (done.has(key) || !seen.has(key)) continue;
    const circle = [...seen].filter((other) => reached.get(other)?.has(key));
    for (const member of circle) done.add(member);
    if (circle.length > 1) found.push(circle.sort());
  }
  return found;
}

/** Which folders use which, by the folder each file belongs to. */
function folders(
  prefix: string,
  folderOf: (path: string) => string | undefined,
  types: boolean,
): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  for (const file of files.filter((path) => path.startsWith(prefix))) {
    const from = folderOf(file.slice(prefix.length));
    if (from === undefined) continue;
    const uses = graph.get(from) ?? new Set();
    graph.set(from, uses);
    for (const target of importsOf(file, types)) {
      const to = target.startsWith(prefix)
        ? folderOf(target.slice(prefix.length))
        : undefined;
      if (to !== undefined && to !== from) uses.add(to);
    }
  }
  return graph;
}

test(`source files stay under ${MAX_LINES} lines`, () => {
  const long = [...files, ...scripts]
    .map((file) => ({ file, lines: text.get(file)?.split("\n").length ?? 0 }))
    .filter(({ file, lines }) => lines > MAX_LINES && !LONG.has(file))
    .map(({ file, lines }) => `${file}: ${lines} lines`);
  assert.deepEqual(long, []);
});

test("the list of long files names only files that are long", () => {
  const short = [...LONG].filter(
    (file) => (text.get(file)?.split("\n").length ?? 0) <= MAX_LINES,
  );
  assert.deepEqual(short, []);
});

test("no files import each other in a circle", () => {
  const graph = new Map(
    files.map((file) => [file, new Set(importsOf(file, false))]),
  );
  assert.deepEqual(circles(graph), []);
});

/** The web app's folders, each of which uses only those before it (docs/develop/code-map.md). */
const LAYERS = ["lib", "state", "commands", "components", "features", "app"];
/** These start the app and the page in a studio's frame, and style them: no other file uses them. */
const STARTS = ["main.tsx", "studio-frame/", "styles/"];
const layerOf = (path: string) =>
  LAYERS.find((layer) => path.startsWith(`${layer}/`));

test("the web app's layers use only the ones below them", () => {
  const upward = files
    .filter((file) => file.startsWith(WEB))
    .flatMap((file) => {
      const from = layerOf(file.slice(WEB.length));
      if (from === undefined) return [];
      return importsOf(file, true)
        .filter((target) => {
          const to = layerOf(target.slice(WEB.length));
          return to === undefined
            ? target.startsWith(WEB)
            : LAYERS.indexOf(to) > LAYERS.indexOf(from);
        })
        .map((target) => `${file} uses ${target}`);
    });
  assert.deepEqual(upward, []);
});

test("every file of the web app is in a layer, and every feature in a group", () => {
  const loose = execFileSync(
    "git",
    ["ls-files", "-co", "--exclude-standard", WEB],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => file !== "" && existsSync(join(ROOT, file)))
    .map((file) => file.slice(WEB.length))
    .filter((path) =>
      path.startsWith("features/")
        ? featureGroupOf(path) === undefined || path.split("/").length < 4
        : layerOf(path) === undefined &&
          !STARTS.some((start) => path.startsWith(start)),
    );
  assert.deepEqual(loose, []);
});

/** The groups of the web app's features, each of which uses only those before it (docs/develop/code-map.md). */
const FEATURE_GROUPS = [
  "apps",
  "agent",
  "conversation",
  "pages",
  "settings",
  "window",
];
const featureGroupOf = (path: string) =>
  FEATURE_GROUPS.find((group) => path.startsWith(`features/${group}/`));

test("the groups of the web app's features use only the ones below them", () => {
  const upward = files
    .filter((file) => file.startsWith(`${WEB}features/`))
    .flatMap((file) => {
      const from = featureGroupOf(file.slice(WEB.length));
      if (from === undefined) return [];
      return importsOf(file, true)
        .filter((target) => {
          const to = featureGroupOf(target.slice(WEB.length));
          return (
            to !== undefined &&
            FEATURE_GROUPS.indexOf(to) > FEATURE_GROUPS.indexOf(from)
          );
        })
        .map((target) => `${file} uses ${target}`);
    });
  assert.deepEqual(upward, []);
});

test("the web app's features depend on each other one way", () => {
  const graph = folders(
    WEB,
    (path) => /^features\/([^/]+\/[^/]+)\//.exec(path)?.[1],
    true,
  );
  assert.deepEqual(circles(graph), []);
});

test("Core's groups use only the ones below them", () => {
  // A type may come from above: it is gone when Core runs. What starts Core and what tests share stand outside.
  const upward = files
    .filter((file) => file.startsWith(CORE))
    .flatMap((file) => {
      const from = groupOf(file.slice(CORE.length));
      if (from === undefined) return [];
      return importsOf(file, false)
        .filter((target) => {
          const to = groupOf(target.slice(CORE.length));
          return to === undefined
            ? target.startsWith(CORE)
            : GROUPS.indexOf(to) > GROUPS.indexOf(from);
        })
        .map((target) => `${file} uses ${target}`);
    });
  assert.deepEqual(upward, []);
});

test("every folder of Core is in a group", () => {
  const loose = files
    .filter((file) => file.startsWith(CORE))
    .map((file) => file.slice(CORE.length))
    .filter((path) => path.includes("/") && !path.startsWith("testing/"))
    .filter((path) => {
      const group = groupOf(path);
      return (
        group === undefined ||
        (!SINGLE.has(group) && path.split("/").length < 3)
      );
    });
  assert.deepEqual(loose, []);
});

test("Core's folders depend on each other one way", () => {
  // `builtins` holds tools and `tools` lists them: the one pair that needs each other.
  const graph = folders(CORE, folderOf, false);
  assert.deepEqual(circles(graph), [["agent/builtins", "agent/tools"]]);
});

test("the pages that code and docs point to exist", () => {
  const pages = execFileSync(
    "git",
    ["grep", "-ohE", "docs/[a-z/-]+\\.md", "--", "apps", "packages"],
    { cwd: ROOT, encoding: "utf8" },
  );
  const missing = [...new Set(pages.split("\n"))].filter(
    (page) => page !== "" && !existsSync(join(ROOT, page)),
  );
  assert.deepEqual(missing, []);
});

test("every package has the same version", () => {
  const packages = execFileSync("git", ["ls-files", "*package.json"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter((file) => file !== "" && existsSync(join(ROOT, file)));
  const versions = packages.map(
    (file) =>
      `${file} ${(JSON.parse(readFileSync(join(ROOT, file), "utf8")) as { version?: string }).version}`,
  );
  const root = versions.find((one) => one.startsWith("package.json "));
  assert.deepEqual(
    versions.filter((one) => one.split(" ")[1] !== root?.split(" ")[1]),
    [],
  );
});
