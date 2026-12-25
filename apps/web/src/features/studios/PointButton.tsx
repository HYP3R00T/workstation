// Turns on pointing: a press on the open screen or on a widget then picks what is there, for the person's next message.
import { IconButton } from "@workstation/ui";
import { MousePointerClickIcon } from "lucide-react";
import { useEffect } from "react";
import { setPointing, usePointing } from "./selection.ts";

export function PointButton({ className = "" }: { className?: string }) {
  const pointing = usePointing();
  useEffect(() => {
    const onKey = ({ key }: KeyboardEvent) => {
      if (key === "Escape") setPointing(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      setPointing(false);
    };
  }, []);
  return (
    <IconButton
      label={pointing ? "Stop pointing" : "Point at a part to ask about it"}
      aria-pressed={pointing}
      className={`${className} ${pointing ? "bg-foreground/15" : ""}`}
      onClick={() => setPointing(!pointing)}
    >
      <MousePointerClickIcon />
    </IconButton>
  );
}
