// Open in terminal and Open in editor: icon buttons that ask Core to open a folder, or a file, in the terminal app and
// the editor chosen in Preferences › General (the first found when none is chosen). Core starts them on its own machine,
// so from another device they are greyed out and say why.
import type { OpenInApps } from "@workstation/protocol";
import { Hint, IconButton } from "@workstation/ui";
import { CodeXmlIcon, SquareTerminalIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";
import { onCoreMachine } from "@/lib/same-machine.ts";
import { useFetched } from "@/lib/use-fetched.ts";

/** The terminal apps and editors on Core's machine, read once per page. */
export function useOpenInApps(): OpenInApps | undefined {
  return useFetched<OpenInApps>("/api/open-in").value;
}

function OpenButton({
  kind,
  folder,
  file,
}: {
  kind: "terminal" | "editor";
  folder: string | undefined;
  file?: string | undefined;
}) {
  const apps = useOpenInApps();
  const [problem, setProblem] = useState<string>();
  const found = kind === "terminal" ? apps?.terminals : apps?.editors;
  const why = !onCoreMachine()
    ? "Opens on Core's machine, not this device"
    : folder === undefined
      ? "No folder to open"
      : found?.length === 0
        ? `No ${kind === "terminal" ? "terminal app" : "editor"} found on this machine`
        : undefined;
  const name = `Open in ${kind}`;
  return (
    <IconButton
      label={problem ?? (why === undefined ? name : `${name}: ${why}`)}
      disabled={why !== undefined}
      onClick={() =>
        void call("POST", "/api/open-in", { kind, folder, file }).then(
          setProblem,
        )
      }
    >
      {kind === "terminal" ? <SquareTerminalIcon /> : <CodeXmlIcon />}
    </IconButton>
  );
}

export function OpenIn({ folder }: { folder: string | undefined }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      <OpenButton kind="terminal" folder={folder} />
      <OpenButton kind="editor" folder={folder} />
    </span>
  );
}

/** Opens a file in the editor, with its folder. */
export const OpenFile = ({ path }: { path: string }) => (
  <OpenButton
    kind="editor"
    folder={path.slice(0, path.lastIndexOf("/"))}
    file={path}
  />
);

/** Where a thing is on the disk, and the way into the editor. */
export function PlaceLine({
  path,
  folder = false,
}: {
  path: string;
  /** It is a folder, such as a studio's. */
  folder?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <Hint
        label={path}
        whenCut
        render={<span className="min-w-0 truncate font-mono" />}
      >
        {path}
      </Hint>
      {folder ? (
        <OpenButton kind="editor" folder={path} />
      ) : (
        <OpenFile path={path} />
      )}
    </div>
  );
}
