// The tests with a real model. run.ts starts them, after it has shown what they may cost and heard a yes.
import { defineConfig } from "vitest/config";
import { TURN_MS } from "./harness.ts";

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.live.ts"],
    // One after another: a provider limits how much it is asked at once.
    fileParallelism: false,
    testTimeout: TURN_MS * 8,
    hookTimeout: TURN_MS,
    sequence: { hooks: "list" },
  },
});
