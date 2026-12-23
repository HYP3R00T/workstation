// What a program and everything it started use of this computer: memory, shared parts counted once, and time to work.
import { readdirSync, readFileSync } from "node:fs";

const read = (path: string): string => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return ""; // It has ended.
  }
};

/** The process and its descendants. */
export function family(pid: number): number[] {
  const children = new Map<number, number[]>();
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    // The name of the program, in brackets, may hold anything.
    const parent = Number(
      read(`/proc/${name}/stat`).split(") ").at(-1)?.split(" ")[1],
    );
    children.set(parent, [...(children.get(parent) ?? []), Number(name)]);
  }
  const all = [pid];
  for (const one of all) all.push(...(children.get(one) ?? []));
  return all;
}

/** How much they have worked, in the system's own units; undefined where the system does not say. */
export function workOf(pid: number): number | undefined {
  if (process.platform !== "linux") return undefined;
  return family(pid)
    .map((one) => {
      const after = read(`/proc/${one}/stat`).split(") ").at(-1)?.split(" ");
      return Number(after?.[11] ?? 0) + Number(after?.[12] ?? 0);
    })
    .reduce((sum, one) => sum + one, 0);
}

/** In megabytes; undefined where the system does not say. */
export function memoryOf(pid: number): number | undefined {
  if (process.platform !== "linux") return undefined;
  const kilobytes = family(pid).map((one) =>
    Number(/^Pss:\s+(\d+)/m.exec(read(`/proc/${one}/smaps_rollup`))?.[1] ?? 0),
  );
  return Math.round(kilobytes.reduce((sum, one) => sum + one, 0) / 1024);
}
