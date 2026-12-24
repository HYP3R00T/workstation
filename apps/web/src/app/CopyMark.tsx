// The mark on a second Workstation: Workstation Dev, or one on a copy of the owner's data, to try a change. The page of a preview has
// its mark outside it, where its own code cannot reach (http/preview-site.ts in Core).
import type { Session } from "@workstation/protocol";
import { DEV_FROM } from "@/lib/dev.ts";
import { useFetched } from "@/lib/use-fetched.ts";

const SAYS = {
  mine: "A copy of your data. It spends from your plans, and project folders are the real ones.",
  agent:
    "A copy of your data, without your models. Project folders are the real ones.",
};

export function CopyMark() {
  const whose = useFetched<Session>("/api/session").value?.preview;
  const [name, says] =
    DEV_FROM !== undefined
      ? ["Workstation Dev", `${DEV_FROM}. Its data is its own.`]
      : whose === undefined || whose === "page"
        ? []
        : ["Preview", SAYS[whose]];
  if (name === undefined) return null;
  return (
    <p className="relative z-10 shrink-0 bg-amber-400 px-3 py-1 text-xs text-black">
      <strong>{name}</strong> {says}
    </p>
  );
}
