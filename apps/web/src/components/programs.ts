// Which programs the list of the busiest shows, and in what order. Core sends the busiest by each measure; the rest is one
// line, which then holds all that is not shown.
import type { MachineDetail, ProgramLoad } from "@workstation/protocol";
import { createStore } from "@/lib/store.ts";

type Programs = NonNullable<MachineDetail["programs"]>;

export const MEASURES = ["cpu", "memory", "disk"] as const;
export type Measure = (typeof MEASURES)[number];

const KEY = "workstation.programs-by.v1";

function kept(): Measure {
  try {
    const value = localStorage.getItem(KEY);
    return MEASURES.find((measure) => measure === value) ?? "cpu";
  } catch {
    return "cpu";
  }
}

/** What the owner sorted by last. */
export const sortedBy = createStore<Measure>(kept());

export function sortBy(measure: Measure): void {
  sortedBy.set(measure);
  try {
    localStorage.setItem(KEY, measure);
  } catch {
    // It is kept until the page closes.
  }
}

/** The first `rows`, always with every studio, the most of `by` first; without it, in Core's order with the studios last. */
export function listed(
  { top, studios, rest }: Programs,
  rows: number,
  by?: Measure,
): { list: ProgramLoad[]; rest: ProgramLoad } {
  const most = (list: readonly ProgramLoad[]) =>
    by === undefined
      ? [...list]
      : // What is not known comes last.
        [...list].sort((a, b) => (b[by] ?? -1) - (a[by] ?? -1));
  const room = by === undefined ? rows : Math.max(rows - studios.length, 3);
  const others = most(top);
  const left = others.slice(room);
  return {
    list: most([...others.slice(0, room), ...studios]),
    rest: {
      ...rest,
      cpu: left.reduce((sum, item) => sum + item.cpu, rest.cpu),
      memory: left.reduce((sum, item) => sum + item.memory, rest.memory),
    },
  };
}
