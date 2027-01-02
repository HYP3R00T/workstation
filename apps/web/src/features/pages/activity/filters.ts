// What the Activity page shows of finished work, as chosen there: kept while the app is open, so that it is found again.
import type {
  WorkAsker,
  WorkGrouping,
  WorkPeriod,
} from "@workstation/protocol";
import { createStore } from "@/lib/store.ts";

export type Filters = {
  period: WorkPeriod;
  /** One hour, day or week of it, from the line. */
  part?: { from: number; to: number; label: string } | undefined;
  /** A project's id, or `none`. */
  project?: string | undefined;
  /** "provider/model". */
  model?: string | undefined;
  by?: WorkAsker | undefined;
  failed: boolean;
  q: string;
};

const NONE: Filters = { period: "week", failed: false, q: "" };

export const filters = createStore<Filters>(NONE);
export const grouping = createStore<WorkGrouping>("project");

/** Another period or other words leave the part of the line that was picked. */
export const choose = (next: Partial<Filters>): void =>
  filters.set({
    ...filters.get(),
    ...(next.period !== undefined || next.q !== undefined
      ? { part: undefined }
      : {}),
    ...next,
  });

export const clearFilters = (): void =>
  filters.set({ ...NONE, period: filters.get().period });

/** For the status bar's tokens of today: all of it, and nothing else. */
export const showToday = (): void => filters.set({ ...NONE, period: "today" });

/** Whether less is asked for than all of the period. */
export const narrowed = ({ period, ...rest }: Filters): boolean =>
  Object.values(rest).some((value) => value !== undefined && Boolean(value));

/** The query for Core. */
export function queryOf(
  { part, failed, q, ...rest }: Filters,
  more: Record<string, string | number> = {},
): string {
  const found = {
    ...rest,
    from: part?.from,
    to: part?.to,
    failed: failed ? "1" : undefined,
    q: q.trim() === "" ? undefined : q.trim(),
    ...more,
  };
  return new URLSearchParams(
    Object.entries(found).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, String(value)]],
    ),
  ).toString();
}
