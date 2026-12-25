// What is in a message box and not sent, in the desktop app. Files that wait there would be lost, so the app is told to
// ask before it closes. What is typed is kept when the app closes or its page opens again, for the next message box. Not
// in a browser, where another tab would get it.
import { useEffect, useRef } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { prefillComposer } from "./prefill.ts";

const KEY = "workstation.typed";
const boxes = new Set<() => string>();
/** Message boxes with files that wait. */
const holding = new Set<symbol>();

/** What stands in the message boxes now. */
export const typedNow = (): string =>
  [...boxes]
    .map((read) => read())
    .filter((typed) => typed.trim() !== "")
    .join("\n\n");

if (desktopApp !== undefined) {
  const kept = localStorage.getItem(KEY);
  localStorage.removeItem(KEY);
  if (kept !== null) prefillComposer(kept);
  // The app asks (window.ts there); a page cannot word the question itself.
  window.addEventListener("beforeunload", (event) => {
    if (holding.size > 0) event.preventDefault();
  });
  window.addEventListener("pagehide", () => {
    const text = typedNow();
    if (text !== "") localStorage.setItem(KEY, text);
  });
}

/** Has the app ask before it closes while a message box holds files that were not sent. */
export function useHoldsFiles(holds: boolean): void {
  useEffect(() => {
    if (!holds) return;
    const box = Symbol();
    holding.add(box);
    return () => void holding.delete(box);
  }, [holds]);
}

/** Has a message box's text kept. */
export function useKeepTyped(text: string): void {
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    const read = () => latest.current;
    boxes.add(read);
    return () => void boxes.delete(read);
  }, []);
}
