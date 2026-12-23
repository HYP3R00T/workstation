// Keeps what is typed and not sent when the desktop app closes or its page opens again, for the next message box. Not in
// a browser, where another tab would get it.
import { useEffect, useRef } from "react";
import { desktopApp } from "@/lib/desktop-app.ts";
import { prefillComposer } from "./prefill.ts";

const KEY = "workstation.typed";
const boxes = new Set<() => string>();

if (desktopApp !== undefined) {
  const kept = localStorage.getItem(KEY);
  localStorage.removeItem(KEY);
  if (kept !== null) prefillComposer(kept);
  window.addEventListener("pagehide", () => {
    const text = [...boxes]
      .map((read) => read())
      .filter((typed) => typed.trim() !== "")
      .join("\n\n");
    if (text !== "") localStorage.setItem(KEY, text);
  });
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
