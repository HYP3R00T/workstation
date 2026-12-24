// The desktop app's safety tests, on the app as it is packed. Packing takes long, so they run only when asked:
//
//   pnpm exec vitest run --config apps/desktop/vitest.packed.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["src/**/*.test.ts"],
    globalSetup: "src/testing/packed.ts",
    // One file after another: two invisible desktops that start together would be taken for each other.
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
    sequence: { hooks: "list" },
  },
});
