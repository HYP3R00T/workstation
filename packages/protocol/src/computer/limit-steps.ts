// How much of a computer agents and studios may use, as the steps of the sliders in Preferences, which Core checks against
// too. This file has no dependencies, so the web app can import it without Zod.

const GB = 1024 ** 3;

/** Of the owner's number, what Core and the app's window take. They are in no group, so the rest is what is held. */
export const APP_GB = 1;

/**
 * The steps for the whole computer: every 2 GB, and 2 GB stay for everything else. The system keeps a little to itself, so
 * what it says is rounded up.
 */
export function memorySteps(total: number): number[] {
  const whole = Math.ceil(total / GB / 2) * 2;
  return stepsOf2(whole - 2);
}

/** A quarter of the computer, and not less than 4 GB where there is as much. */
export function usualMemory(total: number): number {
  const steps = memorySteps(total);
  const quarter = Math.round(Math.ceil(total / GB / 2) / 4) * 2;
  return Math.min(Math.max(4, quarter), steps.at(-1) ?? 2);
}

/** Every 2 threads, and 2 stay for everything else. */
export const threadSteps = (cores: number): number[] => stepsOf2(cores - 2);

/** Half of them. */
export const usualThreads = (cores: number): number =>
  Math.min(
    Math.max(2, Math.floor(cores / 4) * 2),
    threadSteps(cores).at(-1) ?? 2,
  );

const stepsOf2 = (most: number): number[] =>
  Array.from(
    { length: Math.max(1, Math.floor(most / 2)) },
    (_, i) => 2 * i + 2,
  );

const OWN_MEMORY = [
  256, 512, 768, 1024, 1536, 2048, 3072, 4096, 6144, 8192, 12288, 16384, 24576,
  32768, 49152, 65536,
];
const OWN_THREADS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];

/** The steps for one project or studio, up to what all have together, in megabytes and in threads. */
export const ownMemorySteps = (most: number): number[] =>
  upTo(OWN_MEMORY, most);
export const ownThreadSteps = (most: number): number[] =>
  upTo(OWN_THREADS, most);

const upTo = (steps: number[], most: number): number[] => [
  ...steps.filter((step) => step < most),
  most,
];

/** What a studio's Core part has when nobody chose: its threads, and its memory is the setting `studios.memory`. */
export const STUDIO_THREADS = 2;
