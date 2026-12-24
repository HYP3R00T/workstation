// The mark on Workstation Dev. The page of a preview has its mark outside it, where its own code cannot reach
// (http/preview-site.ts in Core).
import { DEV_FROM, NAME } from "@/lib/dev.ts";

export function DevMark() {
  if (DEV_FROM === undefined) return null;
  return (
    <p className="relative z-10 shrink-0 bg-amber-400 px-3 py-1 text-xs text-black">
      <strong>{NAME}</strong> {DEV_FROM}. Its data is its own.
    </p>
  );
}
