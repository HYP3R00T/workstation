// Open in terminal and Open in editor: two icon buttons that ask Core to open a folder in the terminal app and the
// editor chosen in Preferences › General (the first found when none is chosen). Core starts them on its own machine,
// so from another device they are greyed out and say why.
import type { OpenInApps } from "@workstation/protocol";
import { ControlButton } from "@workstation/ui";
import { CodeXmlIcon, SquareTerminalIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { onCoreMachine } from "@/lib/same-machine.ts";
import { useFetched } from "@/lib/use-fetched.ts";

/** The terminal apps and editors on Core's machine, read once per page. */
export function useOpenInApps(): OpenInApps | undefined {
  return useFetched<OpenInApps>("/api/open-in").value;
}

export function OpenIn({
  folder,
  size = "icon-sm",
}: {
  folder: string | undefined;
  size?: "icon-xs" | "icon-sm";
}) {
  const apps = useOpenInApps();
  const [problem, setProblem] = useState<string>();
  const here = onCoreMachine();
  const open = async (kind: "terminal" | "editor") => {
    if (folder === undefined) return;
    setProblem(await call("POST", "/api/open-in", { kind, folder }));
  };
  const why = (kind: "terminal" | "editor") =>
    !here
      ? "Opens on Core's machine, not this device"
      : folder === undefined
        ? "No folder to open"
        : apps !== undefined &&
            (kind === "terminal" ? apps.terminals : apps.editors).length === 0
          ? kind === "terminal"
            ? "No terminal app found on this machine"
            : "No editor found on this machine"
          : undefined;
  const terminal = why("terminal");
  const editor = why("editor");
  return (
    <span className="inline-flex items-center gap-0.5">
      <ControlButton
        label={
          problem ??
          (terminal === undefined
            ? "Open in terminal"
            : `Open in terminal: ${terminal}`)
        }
        size={size}
        disabled={terminal !== undefined}
        onClick={() => void open("terminal")}
      >
        <SquareTerminalIcon />
      </ControlButton>
      <ControlButton
        label={
          problem ??
          (editor === undefined
            ? "Open in editor"
            : `Open in editor: ${editor}`)
        }
        size={size}
        disabled={editor !== undefined}
        onClick={() => void open("editor")}
      >
        <CodeXmlIcon />
      </ControlButton>
    </span>
  );
}
