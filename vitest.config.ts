// Every test of the repository, one project for each app and package that has any: `pnpm exec vitest`, or one of them
// with `--project web`. What each option does: https://vitest.dev/config/
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  test: {
    // Many tests start real programs, which are slow on a busy computer.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // `afterAll` hooks run in the order they are written.
    sequence: { hooks: "list" },
    // Core's tests start programs of their own, so as many at once as there are processors would take too much memory.
    maxWorkers: "50%",
    projects: [
      {
        test: {
          name: "core",
          // No test asks the Claude Code installed on this computer: those about it bring a stand-in.
          env: { WORKSTATION_FIND_CLAUDE: "0" },
          root: at("apps/core"),
          include: ["{src,live}/**/*.test.ts"],
          // Tests that a new studio starts with: src/studios/template.test.ts runs them, as its maker does.
          exclude: ["src/studios/template/**"],
        },
      },
      {
        resolve: { alias: { "@": at("apps/web/src") } },
        test: { name: "web", root: at("apps/web") },
      },
      { test: { name: "desktop", root: at("apps/desktop") } },
      { test: { name: "protocol", root: at("packages/protocol") } },
      { test: { name: "ui", root: at("packages/ui") } },
      {
        test: {
          name: "repository",
          root: at("."),
          include: ["*.test.ts"],
        },
      },
    ],
  },
});
