// How the programs that run all day keep their memory small: Core, a studio's, and the one that watches a network. They
// rest most of the time, so what they hold then counts more than the last bit of speed. Measured in docs/designs/parts.md.

/** For Node: it tidies up sooner, and compiles less ahead. */
export const LITTLE_MEMORY = [
  "--max-semi-space-size=1",
  "--optimize-for-size",
] as const;

/** For the C library: one pool of memory for all threads, and what is free goes back to the computer. */
export const LITTLE_MEMORY_ENV: Readonly<Record<string, string>> = {
  MALLOC_ARENA_MAX: "1",
  MALLOC_TRIM_THRESHOLD_: "131072",
  MALLOC_MMAP_THRESHOLD_: "131072",
};

/** Takes them out again, once this program has read them: what it starts for a person or an agent runs as usual. */
export function forgetLittleMemory(): void {
  for (const [name, value] of Object.entries(LITTLE_MEMORY_ENV))
    if (process.env[name] === value) delete process.env[name];
}
