// A hook's file as it is now, which switching it on agrees to.
import type { HookInfo } from "@workstation/protocol";
import { PlaceLine } from "@/components/OpenIn.tsx";
import { FileText } from "./FileText.tsx";

export const HookFile = ({ hook }: { hook: HookInfo }) => (
  <div className="flex flex-col gap-1">
    <PlaceLine path={hook.path} />
    <FileText name={`${hook.name} file`} text={hook.text} />
  </div>
);
