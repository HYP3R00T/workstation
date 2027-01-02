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
  /** As Core keys them (`accountParts`). */
  account?: string | undefined;
  by?: WorkAsker | undefined;
  failed: boolean;
  q: string;
};

const NONE: Filters = { period: "week", failed: false, q: "" };

export const filters = createStore<Filters>(NONE);
export const grouping = createStore<WorkGrouping>("project");

export const PERIOD_NAMES: Record<WorkPeriod, string> = {
  today: "Today",
  week: "7 days",
  month: "30 days",
  all: "All time",
};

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

/** The query with a group of it among the filters, for a list of something else inside that group. */
export function within(query: string, kind: WorkGrouping, key: string): string {
  const params = new URLSearchParams(query);
  params.delete("group");
  if (kind === "day") {
    const next = new Date(Number(key));
    next.setDate(next.getDate() + 1);
    // One hour of it may be picked already.
    if (!params.has("from") || Number(params.get("from")) < Number(key))
      params.set("from", key);
    if (!params.has("to") || Number(params.get("to")) > next.getTime())
      params.set("to", String(next.getTime()));
  } else if (kind !== "conversation") params.set(kind, key);
  return params.toString();
}
