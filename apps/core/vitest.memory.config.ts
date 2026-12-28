// The tests of what happens when a program takes too much memory (the tag `fills-memory`), with the rest of their files.
// Linux ends about five programs in them, and the desktop tells its owner of each, so they run only when asked:
//
//   pnpm exec vitest run --config apps/core/vitest.memory.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: [
      "src/safety/fence/hold.test.ts",
      "src/apps/studios/process/process.test.ts",
    ],
    env: { WORKSTATION_FIND_CLAUDE: "0" },
    tags: [{ name: "fills-memory" }],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
    sequence: { hooks: "list" },
  },
});
