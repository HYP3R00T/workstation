// Every test of the repository, one project for each app and package that has any: `pnpm exec vitest`, or one of them
// with `--project web`. What each option does: https://vitest.dev/config/
import { globSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { Guarded } from "./tests/guard.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** They make whole versions of the app, a Node in each: too much for /tmp, which is in memory. */
const LONG = [
  "src/install/lifecycle/{update,update-*,back-*,release-update,restore}.test.ts",
  "src/install/pack/pack.test.ts",
];
const onDisk = process.env.TMPDIR ?? join(homedir(), ".cache/ws-tests");
mkdirSync(onDisk, { recursive: true });

/** The page's tests that put something in place of a module, a timer or the browser: they would get in each other's way. */
const web = at("apps/web");
const APART = globSync("**/*.test.ts", {
  cwd: web,
  exclude: ["node_modules", "dist"],
}).filter((name) => /\bvi\./.test(readFileSync(join(web, name), "utf8")));
const page = { resolve: { alias: { "@": at("apps/web/src") } } };

const env = {
  // No test asks the Claude Code installed on this computer: those about it bring a stand-in.
  WORKSTATION_FIND_CLAUDE: "0",
  // Core waits two seconds and more before it asks a model again.
  WORKSTATION_RETRY_MS: "20",
  // Tests start Node many hundred times: each start after the first finds its code compiled.
  NODE_COMPILE_CACHE: join(onDisk, "node-compile-cache"),
};

export default defineConfig({
  test: {
    // Many tests start real programs, which are slow on a busy computer.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // `afterAll` hooks run in the order they are written. A heavy run is first looked at by the guard.
    sequence: { hooks: "list", sequencer: Guarded },
    // Core's tests start programs of their own, and the computer is in use meanwhile.
    maxWorkers: 4,
    tags: [
      {
        name: "fills-memory",
        description: "Has Linux end a program that takes too much memory",
        // The desktop tells its owner of each, as of any program that ran out of memory: vitest.memory.config.ts runs them.
        skip: true,
      },
    ],
    projects: [
      {
        test: {
          name: "core",
          env,
          root: at("apps/core"),
          include: ["{src,live}/**/*.test.ts"],
          // Tests that a new studio starts with: src/apps/studios/folders/template.test.ts runs them, as its maker does.
          exclude: ["src/apps/studios/template/**", ...LONG],
        },
      },
      {
        test: {
          name: "core-long",
          env: { ...env, TMPDIR: onDisk },
          root: at("apps/core"),
          include: LONG,
          // After all others.
          sequence: { groupOrder: 1 },
        },
      },
      {
        ...page,
        test: {
          name: "web",
          root: web,
          exclude: ["**/node_modules/**", "**/dist/**", ...APART],
          // They share what they import, which is most of their time.
          isolate: false,
        },
      },
      { ...page, test: { name: "web-apart", root: web, include: APART } },
      {
        // As metro.config.js finds them, since the app is apart from the workspace.
        resolve: {
          alias: {
            "@workstation/protocol/names": at("packages/protocol/src/names.ts"),
            "@workstation/protocol/connect-link": at(
              "packages/protocol/src/access/connect-link.ts",
            ),
          },
        },
        test: { name: "android", root: at("apps/android") },
      },
      { test: { name: "desktop", root: at("apps/desktop") } },
      { test: { name: "protocol", root: at("packages/protocol") } },
      { test: { name: "ui", root: at("packages/ui") } },
      { test: { name: "repository", root: at("tests") } },
    ],
  },
});
