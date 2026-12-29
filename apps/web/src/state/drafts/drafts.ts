// What is typed and not sent or saved yet, kept in this browser until it is: leaving the page, a reload, an update and
// closing the app lose none of it. Every box has a key of its own, and two views of one thing share a key. A secret
// never goes in here. The files of a message are too large for this place: draft-files.ts has them.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const PREFIX = "workstation.draft.";
/** Writing waits this long after a key, so that typing costs nothing. */
const WAIT_MS = 300;

const drafts = new Map<string, unknown>();
/** Changed, and not written yet. */
const waiting = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function tell(): void {
  for (const listener of listeners) listener();
}

function take(name: string, text: string | null): void {
  if (!name.startsWith(PREFIX)) return;
  const key = name.slice(PREFIX.length);
  // What was typed here since is newer.
  if (waiting.has(key)) return;
  try {
    if (text === null) drafts.delete(key);
    else drafts.set(key, JSON.parse(text));
  } catch {
    drafts.delete(key);
  }
}

/** Writes what changed now, as a page does that is about to go. */
export function writeDrafts(): void {
  clearTimeout(timer);
  timer = undefined;
  for (const key of waiting) {
    const value = drafts.get(key);
    try {
      if (value === undefined) localStorage.removeItem(PREFIX + key);
      else localStorage.setItem(PREFIX + key, JSON.stringify(value));
      waiting.delete(key);
    } catch {
      // The browser is full: it stays on the page, and is tried again with the next change.
    }
  }
}

if (typeof window !== "undefined") {
  for (const name of Object.keys(localStorage))
    take(name, localStorage.getItem(name));
  window.addEventListener("pagehide", writeDrafts);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") writeDrafts();
  });
  // Another window of this browser: what is sent there is gone here too.
  window.addEventListener("storage", ({ key, newValue }) => {
    if (key === null) return;
    take(key, newValue);
    tell();
  });
}

export const draftOf = <T>(key: string): T | undefined =>
  drafts.get(key) as T | undefined;

export const draftKeys = (): string[] => [...drafts.keys()];

/** Whether all is written that can be: not while the browser has no room. */
export const draftsWritten = (): boolean => waiting.size === 0;

/** Keeps `value` as the draft; `undefined` drops it. */
export function putDraft(key: string, value: unknown): void {
  if (drafts.get(key) === value) return;
  if (value === undefined) drafts.delete(key);
  else drafts.set(key, value);
  waiting.add(key);
  timer ??= setTimeout(writeDrafts, WAIT_MS);
  tell();
}

export function onDrafts(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const same = (one: unknown, other: unknown): boolean =>
  one === other ||
  (typeof one === "object" &&
    typeof other === "object" &&
    JSON.stringify(one) === JSON.stringify(other));

/** As `useState`, but what differs from `start` is kept. The last of the three drops it, back to `start`. */
export function useDraft<T>(
  key: string,
  start: T,
): [T, (next: T | ((now: T) => T)) => void, () => void] {
  const kept = useSyncExternalStore(onDrafts, () => draftOf<T>(key));
  const latest = useRef({ key, start });
  latest.current = { key, start };
  const set = useCallback((next: T | ((now: T) => T)) => {
    const { key, start } = latest.current;
    const value =
      typeof next === "function"
        ? (next as (now: T) => T)(draftOf<T>(key) ?? start)
        : next;
    putDraft(key, same(value, start) ? undefined : value);
  }, []);
  const drop = useCallback(() => putDraft(latest.current.key, undefined), []);
  // It was saved: there is nothing left to keep.
  useEffect(() => {
    if (kept !== undefined && same(kept, start)) putDraft(key, undefined);
  }, [key, kept, start]);
  return [kept ?? start, set, drop];
}

/**
 * The draft of a form that changes something: it counts only as long as that is what it was, told by `of`, so that a
 * form left open for days does not bring back what was changed elsewhere since.
 */
export function useFormDraft<T>(
  key: string,
  start: T,
  of = "",
): [T, (next: T | ((now: T) => T)) => void, () => void] {
  const [kept, setKept, drop] = useDraft<{ of: string; form: T } | undefined>(
    key,
    undefined,
  );
  const form = kept?.of === of ? kept.form : start;
  const latest = useRef({ of, start });
  latest.current = { of, start };
  const set = useCallback(
    (next: T | ((now: T) => T)) =>
      setKept((was) => {
        const { of, start } = latest.current;
        const now = was?.of === of ? was.form : start;
        const value =
          typeof next === "function" ? (next as (now: T) => T)(now) : next;
        return same(value, start) ? undefined : { of, form: value };
      }),
    [setKept],
  );
  return [form, set, drop];
}

/** Which editor a page has open, so that coming back opens it again when something was typed in it. */
export function useOpenEditor<T>(
  key: string,
  draftKey: (open: T) => string,
): [T | undefined, (open: T | undefined) => void] {
  const [open, setOpen] = useState<T | undefined>(() => {
    const kept = draftOf<T>(key);
    return kept !== undefined && draftOf(draftKey(kept)) !== undefined
      ? kept
      : undefined;
  });
  return [
    open,
    (next) => {
      putDraft(key, next);
      setOpen(() => next);
    },
  ];
}

type Left = { text: string; saved: string };

/**
 * A text that is saved as the cursor leaves its box. When the page goes first, it is saved as the box goes or comes
 * back, unless it was changed elsewhere meanwhile: then the box shows it and saves nothing by itself.
 */
export function useSavedText(
  key: string,
  saved: string,
  onSave: (text: string) => void,
) {
  const kept = useSyncExternalStore(onDrafts, () => draftOf<Left>(key));
  const text = kept?.text ?? saved;
  const editing = useRef(false);
  const latest = useRef({ saved, onSave });
  latest.current = { saved, onSave };
  useEffect(() => {
    const finish = () => {
      const left = draftOf<Left>(key);
      if (left !== undefined && left.saved === latest.current.saved)
        latest.current.onSave(left.text);
    };
    finish();
    return finish;
  }, [key]);
  // What was saved has arrived, or it was changed elsewhere while nobody was typing here.
  const before = useRef(saved);
  useEffect(() => {
    if (before.current === saved) return;
    before.current = saved;
    if (!editing.current || draftOf<Left>(key)?.text === saved)
      putDraft(key, undefined);
  }, [key, saved]);
  // It was saved while the box was away.
  useEffect(() => {
    if (!editing.current && kept?.text.trim() === saved.trim())
      putDraft(key, undefined);
  }, [key, kept, saved]);
  return {
    text,
    setText: (next: string) =>
      putDraft(key, next === saved ? undefined : { text: next, saved }),
    onFocus: () => {
      editing.current = true;
    },
    onBlur: () => {
      editing.current = false;
      if (text.trim() === saved.trim()) putDraft(key, undefined);
      if (text !== saved) onSave(text);
    },
  };
}
