// The file a tool or an MCP server is from, and the person's yes to it as it stands.
import type { AllowedTool, MadeTool } from "@workstation/protocol";
import { Button, ErrorLine } from "@workstation/ui";
import { useEffect, useState } from "react";
import { PlaceLine } from "@/components/OpenIn.tsx";
import { request } from "@/lib/api.ts";
import { FileText } from "./FileText.tsx";

export function MadeFile({
  made,
  name,
  onChanged,
}: {
  made: MadeTool;
  name: string;
  /** Called after a yes, or one taken back. */
  onChanged?: (() => void) | undefined;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState<string>();
  // They come back from the sign-in page.
  useEffect(() => {
    if (signIn === undefined || onChanged === undefined) return;
    window.addEventListener("focus", onChanged);
    return () => window.removeEventListener("focus", onChanged);
  }, [signIn, onChanged]);
  const allow = async (on: boolean) => {
    setBusy(true);
    const answer = await request<AllowedTool>("PUT", "/api/tools/allow", {
      key: made.key,
      hash: made.hash,
      on,
    });
    setBusy(false);
    setError(answer.ok ? undefined : answer.problem);
    setSignIn(answer.ok ? answer.value.signIn : undefined);
    onChanged?.();
  };
  return (
    <div className="flex flex-col gap-1">
      <PlaceLine path={made.path} />
      <FileText name={`${name} file`} text={made.text} />
      {made.note === undefined ? null : (
        <p className="text-xs leading-relaxed">{made.note}</p>
      )}
      <ErrorLine>{made.problem ?? error}</ErrorLine>
      {made.problem !== undefined ? null : signIn !== undefined ? (
        <Button
          size="sm"
          className="self-start"
          nativeButton={false}
          render={
            <a href={signIn} target="_blank" rel="noreferrer noopener">
              Sign in
            </a>
          }
        />
      ) : (
        <Button
          variant={made.state === "on" ? "ghost" : "default"}
          size="sm"
          className="self-start"
          disabled={busy}
          onClick={() => void allow(made.state !== "on")}
        >
          {made.state === "on" ? "Don't allow" : "Allow"}
        </Button>
      )}
    </div>
  );
}
