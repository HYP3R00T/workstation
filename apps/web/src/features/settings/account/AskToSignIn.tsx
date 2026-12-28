// On the signed-out page: asks the window that is signed in to let this browser in, and shows the code to compare there.
import type { AskedSignIn, ClaimedSignIn } from "@workstation/protocol";
import { Button, Spinner } from "@workstation/ui";
import { useEffect, useState } from "react";
import { request } from "@/lib/api.ts";
import { NAME } from "@/lib/workstation-dev.ts";
import { codeInTwo } from "./format.ts";

const LOOK_MS = 1500;
/** Kept for this tab, so that a reload goes on with the same request. */
const KEPT = "workstation.asked";

function kept(): AskedSignIn | undefined {
  try {
    const asked = JSON.parse(
      sessionStorage.getItem(KEPT) ?? "null",
    ) as AskedSignIn | null;
    return asked !== null && asked.expiresAt > Date.now() ? asked : undefined;
  } catch {
    return undefined;
  }
}

export function AskToSignIn({ onLogin }: { onLogin: (code: string) => void }) {
  const [asked, setAsked] = useState(kept);
  const [seen, setSeen] = useState(asked?.seen ?? false);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    if (asked === undefined) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const look = async () => {
      const answer = await request<ClaimedSignIn>(
        "POST",
        "/api/sign-in-asks/claim",
        { secret: asked.secret },
      );
      if (stopped) return;
      if (answer.ok && answer.value.state !== "waiting") {
        sessionStorage.removeItem(KEPT);
        if (answer.value.state === "allowed")
          return onLogin(answer.value.login);
        setAsked(undefined);
        setProblem("It was not allowed, or took longer than five minutes.");
        return;
      }
      if (answer.ok && answer.value.state === "waiting")
        setSeen(answer.value.seen);
      timer = setTimeout(look, LOOK_MS);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [asked, onLogin]);

  const ask = async () => {
    setProblem(undefined);
    const answer = await request<AskedSignIn>("POST", "/api/sign-in-asks");
    if (!answer.ok) return setProblem(answer.problem);
    sessionStorage.setItem(KEPT, JSON.stringify(answer.value));
    setSeen(answer.value.seen);
    setAsked(answer.value);
  };

  if (asked === undefined)
    return (
      <div className="flex flex-col gap-2">
        <p className="leading-relaxed text-muted-foreground">
          Allow this browser from the desktop app, or from another browser that
          is signed in.
        </p>
        <Button onClick={() => void ask()}>Ask to sign in</Button>
        {problem === undefined ? null : (
          <p role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        )}
      </div>
    );
  return (
    <div role="status" className="flex flex-col items-center gap-2 py-2">
      <p className="font-mono text-3xl font-semibold tracking-wider">
        {codeInTwo(asked.code)}
      </p>
      <p className="flex items-center gap-2 text-center text-muted-foreground">
        <Spinner />
        {seen
          ? `Press Allow in ${NAME}, if it shows this code.`
          : "Open the Workstation desktop app, and press Allow if it shows this code."}
      </p>
    </div>
  );
}
