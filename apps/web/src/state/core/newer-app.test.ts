import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { appIsNewer } from "./newer-page.ts";

const at = vi.hoisted(() => ({ free: false, starts: 0 }));
vi.mock("@/state/drafts/typed.ts", () => ({ losesNothing: () => at.free }));
vi.mock("@/lib/desktop-app.ts", () => ({
  desktopApp: {
    startAgain: async () => {
      at.starts += 1;
    },
  },
}));

test("a newer desktop app opens by itself once nothing gets lost, and is asked to only once", () => {
  vi.useFakeTimers();
  try {
    appIsNewer(false);
    vi.advanceTimersByTime(5000);
    appIsNewer(true);
    vi.advanceTimersByTime(5000);
    assert.equal(at.starts, 0);
    at.free = true;
    vi.advanceTimersByTime(1000);
    assert.equal(at.starts, 1);
    appIsNewer(true);
    vi.advanceTimersByTime(5000);
    assert.equal(at.starts, 1);
  } finally {
    vi.useRealTimers();
  }
});
