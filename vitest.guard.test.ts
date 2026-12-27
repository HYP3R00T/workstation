import { expect, test } from "vitest";
import { isHeavy, pressureIn, whyBusy } from "./vitest.guard.ts";

test("a desktop in normal use is not busy, and neither is one that says nothing", () => {
  expect(
    whyBusy({ cpu: 4, memory: 0.1, io: 3, temperature: 62 }),
  ).toBeUndefined();
  expect(whyBusy({})).toBeUndefined();
});

test("each kind of load alone makes a heavy run wait, and is named", () => {
  expect(whyBusy({ cpu: 41.3 })).toContain("the processor 41%");
  expect(whyBusy({ memory: 9 })).toContain("the memory 9%");
  expect(whyBusy({ io: 30 })).toContain("the disk 30%");
  // Whisper: a few processors at full speed, for which nothing else has to wait.
  expect(whyBusy({ cpu: 0.6, memory: 0, io: 0.1, temperature: 94 })).toContain(
    "94 °C",
  );
});

test("many files are a heavy run, and so is one of the long ones", () => {
  expect(isHeavy(Array(25).fill("core"))).toBe(false);
  expect(isHeavy(Array(26).fill("web"))).toBe(true);
  expect(isHeavy(["core", "core-long"])).toBe(true);
});

test("the pressure is the average of the last minute", () => {
  const text =
    "some avg10=1.05 avg60=0.35 avg300=0.62 total=19\nfull avg10=0.00 avg60=7.00 avg300=0.00 total=0";
  expect(pressureIn(text)).toBe(0.35);
  expect(pressureIn("")).toBeUndefined();
});
