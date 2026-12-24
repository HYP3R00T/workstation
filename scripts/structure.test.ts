// Keeps the code easy to find and follow: files stay small, no files import each other in a circle, and folders depend
// one way. When a rule fails, split the file by topic or move the shared part down a layer; do not raise the limit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const MAX_LINES = 600;
/** Long because they are one list or drawing, or come from shadcn as they are. */
const LONG = new Set([
  "apps/core/src/conversation/channel.ts",
  "apps/web/src/features/gallery/examples.tsx",
  "apps/web/src/features/home/pixel-city.ts",
  "packages/protocol/src/settings.ts",
  "packages/protocol/src/themes.ts",
  "packages/ui/src/ui/sidebar.tsx",
]);

const files = execFileSync(
  "git",
  ["ls-files", "-co", "--exclude-standard", "*.ts", "*.tsx"],
  { cwd: ROOT, encoding: "utf8" },
)
  .split("\n")
  .filter(
    (file) =>
      file !== "" && !file.includes(".test.") && existsSync(join(ROOT, file)),
  );
const text = new Map(
  files.map((file) => [file, readFileSync(join(ROOT, file), "utf8")]),
);

const WEB = "apps/web/src/";
const CORE = "apps/core/src/";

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
  const long = files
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

test("the web app's layers use only the ones below them", () => {
  const LAYERS = ["lib", "state", "commands", "components", "features", "app"];
  const layerOf = (path: string) =>
    LAYERS.find((layer) => path.startsWith(`${layer}/`));
  const upward = files
    .filter((file) => file.startsWith(WEB))
    .flatMap((file) => {
      const from = layerOf(file.slice(WEB.length));
      if (from === undefined) return [];
      return importsOf(file, true)
        .filter((target) => {
          const to = layerOf(target.slice(WEB.length));
          return to !== undefined && LAYERS.indexOf(to) > LAYERS.indexOf(from);
        })
        .map((target) => `${file} uses ${target}`);
    });
  assert.deepEqual(upward, []);
});

test("the web app's features depend on each other one way", () => {
  const graph = folders(
    WEB,
    (path) => /^features\/([^/]+)\//.exec(path)?.[1],
    true,
  );
  assert.deepEqual(circles(graph), []);
});

test("Core's folders depend on each other one way", () => {
  // `builtins` holds tools and `tools` lists them: the one pair that needs each other.
  const graph = folders(CORE, (path) => /^([^/]+)\//.exec(path)?.[1], false);
  assert.deepEqual(circles(graph), [["builtins", "tools"]]);
});

test("the pages that code and docs point to exist", () => {
  const pages = execFileSync(
    "git",
    ["grep", "-ohE", "docs/[a-z/-]+\\.md", "--", "apps", "packages", "studios"],
    { cwd: ROOT, encoding: "utf8" },
  );
  const missing = [...new Set(pages.split("\n"))].filter(
    (page) => page !== "" && !existsSync(join(ROOT, page)),
  );
  assert.deepEqual(missing, []);
});

test("the parts for studios are the same ones for Core's build and for the page that loads them", () => {
  const files = readdirSync(join(ROOT, "packages/parts/src"))
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => name.slice(0, -4))
    .sort();
  const built = /export const PARTS = \[([^\]]*)\]/.exec(
    text.get("apps/core/src/studios/build.ts") ?? "",
  )?.[1];
  assert.deepEqual(
    [...(built ?? "").matchAll(/"(\w+)"/g)].map(([, name]) => name),
    files,
  );
  const loaded = text.get("apps/web/src/frame/main.tsx") ?? "";
  assert.deepEqual(
    [
      ...loaded.matchAll(/(\w+): \(\) => import\("@workstation\/parts\/\1"\)/g),
    ].map(([, name]) => name),
    files,
  );
});
