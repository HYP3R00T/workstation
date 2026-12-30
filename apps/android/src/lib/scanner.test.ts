import assert from "node:assert/strict";
import { test, vi } from "vitest";

const native = vi.hoisted(() => ({
  get: (_told: (part: number) => void): Promise<void> => Promise.resolve(),
}));
vi.mock("./phone", () => ({
  phone: { getScanner: (told: (part: number) => void) => native.get(told) },
}));
const { getScanner, scanner } = await import("./scanner");

test("the scanner says how far it is, gives up when nothing comes, and is asked for again", async () => {
  vi.useFakeTimers();
  let told: (part: number) => void = () => undefined;
  native.get = (tell) => {
    told = tell;
    return new Promise(() => undefined);
  };
  const first = getScanner();
  assert.equal(getScanner(), first);
  const failed = assert.rejects(first);
  await vi.advanceTimersByTimeAsync(40_000);
  told(0.5);
  assert.deepEqual(scanner.get(), { state: "getting", part: 0.5 });
  await vi.advanceTimersByTimeAsync(40_000);
  assert.equal(scanner.get().state, "getting");
  await vi.advanceTimersByTimeAsync(10_000);
  await failed;
  assert.equal(scanner.get().state, "missing");
  native.get = () => Promise.resolve();
  await getScanner();
  assert.equal(scanner.get().state, "ready");
  // What comes late changes nothing.
  told(0.9);
  assert.equal(scanner.get().state, "ready");
  vi.useRealTimers();
});
