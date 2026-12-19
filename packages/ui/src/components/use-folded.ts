import { useState } from "react";

const KEY = "workstation.switch-groups";

function stored(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<
      string,
      boolean
    >;
  } catch {
    return {};
  }
}

/** Open or shut for one group, remembered in this browser; shut until opened. */
export function useFolded(
  id: string,
  initial = false,
): [boolean, (next: boolean) => void] {
  const [open, setOpen] = useState(() => stored()[id] ?? initial);
  return [
    open,
    (next) => {
      setOpen(next);
      localStorage.setItem(KEY, JSON.stringify({ ...stored(), [id]: next }));
    },
  ];
}
