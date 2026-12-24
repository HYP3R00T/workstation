// @workstation/ui must stay a library any project can take: it may import only itself, its own npm dependencies and
// Node, never another package of this workspace (the protocol, Core's types) and never the app. The app passes its own
// data in through props.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";

const root = new URL(".", import.meta.url).pathname;
const manifest = JSON.parse(
  readFileSync(join(root, "..", "package.json"), "utf8"),
) as {
  dependencies: Record<string, string>;
  peerDependencies?: Record<string, string>;
};
const allowed = new Set([
  ...Object.keys(manifest.dependencies),
  ...Object.keys(manifest.peerDependencies ?? {}),
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? files(path)
      : /\.(ts|tsx)$/.test(name)
        ? [path]
        : [];
  });
}

const packageOf = (specifier: string) =>
  specifier.startsWith("@")
    ? specifier.split("/").slice(0, 2).join("/")
    : (specifier.split("/")[0] ?? specifier);

test("the package depends on no other package of this workspace", () => {
  const own = Object.entries(manifest.dependencies).filter(
    ([name, range]) =>
      name.startsWith("@workstation/") || range.startsWith("workspace:"),
  );
  assert.deepEqual(own, []);
});

test("its source imports only relative files, Node, and its own dependencies and peers", () => {
  const bad: string[] = [];
  for (const file of files(root)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(
      /(?:^|\n)\s*(?:import|export)\b[^"'`;]*?from\s+["']([^"']+)["']|(?:^|\n)\s*import\s+["']([^"']+)["']/g,
    )) {
      const specifier = match[1] ?? match[2] ?? "";
      if (specifier.startsWith(".") || specifier.startsWith("node:")) continue;
      if (allowed.has(packageOf(specifier))) continue;
      if (specifier === "vitest" && file.endsWith(".test.ts")) continue;
      bad.push(`${file.slice(root.length)} imports ${specifier}`);
    }
  }
  assert.deepEqual(bad, []);
});
