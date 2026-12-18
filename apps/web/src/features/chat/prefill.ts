// Text for the next message box that shows: a page that starts a conversation about something (a pull request on a
// project's GitHub list) leaves its text here, and the box takes it once, so the owner reads and sends it themself.
let pending: string | undefined;
const listeners = new Set<() => void>();

export function prefillComposer(text: string): void {
  pending = text;
  for (const listener of listeners) listener();
}

/** The waiting text, now taken: the next box gets nothing. */
export function takePrefill(): string | undefined {
  const text = pending;
  pending = undefined;
  return text;
}

export function onPrefill(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
