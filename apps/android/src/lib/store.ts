import { useSyncExternalStore } from "react";

/** A value outside React that screens follow. */
export type Store<T> = {
  get: () => T;
  set: (next: T) => void;
  use: () => T;
};

export function createStore<T>(first: T): Store<T> {
  let value = first;
  const listeners = new Set<() => void>();
  const get = () => value;
  const listen = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    get,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    use: () => useSyncExternalStore(listen, get, get),
  };
}
