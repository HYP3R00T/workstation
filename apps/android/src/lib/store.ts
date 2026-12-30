import { useSyncExternalStore } from "react";

/** A value outside React that screens follow. */
export type Store<T> = {
  get: () => T;
  set: (next: T) => void;
  use: () => T;
  /** Runs `then` after each change. Returns what ends that. */
  listen: (then: () => void) => () => void;
};

export function createStore<T>(first: T): Store<T> {
  let value = first;
  const listeners = new Set<() => void>();
  const get = () => value;
  const listen = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    get,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    listen,
    use: () => useSyncExternalStore(listen, get, get),
  };
}
