// Which projects the owner closed in the threads list, kept in this browser so the list comes back the way it was
// left. A project not named here is open. Only the arrow beside a project, and "Collapse all projects", change it.
import { useSyncExternalStore } from "react";

const KEY = "workstation.projects.closed";

function read(): ReadonlySet<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(
      Array.isArray(list)
        ? list.filter((id): id is string => typeof id === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

let closed = read();
const listeners = new Set<() => void>();

function write(next: ReadonlySet<string>): void {
  closed = next;
  localStorage.setItem(KEY, JSON.stringify([...next]));
  for (const listener of listeners) listener();
}

/** Opens or closes one project. */
export function setProjectOpen(id: string, open: boolean): void {
  const next = new Set(closed);
  if (open) next.delete(id);
  else next.add(id);
  write(next);
}

/** Closes every project in `ids`. */
export function closeProjects(ids: readonly string[]): void {
  write(new Set([...closed, ...ids]));
}

/** Whether the project is open in the list. */
export function useProjectOpen(id: string): boolean {
  return !useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => closed,
  ).has(id);
}
