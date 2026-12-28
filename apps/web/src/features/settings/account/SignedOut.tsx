// The signed-out page: asking to be let in, why a login link failed, and a field to paste a link or code into. The place
// that was asked for stays in the address, after the #, and opens after signing in.
import type { LoginFailure } from "@workstation/protocol";
import { Button, Input } from "@workstation/ui";
import { AlertTriangleIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Logo } from "@/components/Logo.tsx";
import { NAME } from "@/lib/workstation-dev.ts";
import { AskToSignIn } from "./AskToSignIn.tsx";

const FAILURES: Record<LoginFailure, string> = {
  invalid: "That login link is not valid. Check that you copied all of it.",
  expired: "That login link expired. Links work for five minutes.",
  used: "That login link was already used. Each link works once.",
  rate_limited: "Too many sign-in attempts. Wait a minute, then try again.",
};

/** Reads `?login=<reason>` once and removes it from the address. */
function takeLoginFailure(): LoginFailure | undefined {
  const url = new URL(window.location.href);
  const reason = url.searchParams.get("login");
  if (reason === null) return undefined;
  url.searchParams.delete("login");
  window.history.replaceState(null, "", url);
  return reason in FAILURES ? (reason as LoginFailure) : "invalid";
}

/** The code in a pasted login link, or the pasted text itself when it is a bare code. */
function codeFrom(input: string): string | undefined {
  const text = input.trim();
  if (text === "") return undefined;
  try {
    return new URL(text).searchParams.get("code") ?? undefined;
  } catch {
    return /^[\w-]{20,}$/.test(text) ? text : undefined;
  }
}

const logIn = (code: string) =>
  window.location.assign(
    `/login?code=${encodeURIComponent(code)}${window.location.hash}`,
  );

export function SignedOut() {
  const [failure] = useState(takeLoginFailure);
  const [pasted, setPasted] = useState("");
  const [problem, setProblem] = useState<string | undefined>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const code = codeFrom(pasted);
    if (code === undefined) {
      setProblem("Paste the whole login link, starting with http.");
      return;
    }
    logIn(code);
  };

  return (
    <div className="grid min-h-svh place-items-center bg-sidebar p-4 text-foreground">
      <main className="w-full max-w-md rounded-2xl border bg-background p-7 text-sm shadow-sm">
        <Logo size={40} className="mb-4" />
        <h1 className="mb-1 text-lg font-semibold">Sign in to {NAME}</h1>
        {failure !== undefined ? (
          <p
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive"
          >
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            {FAILURES[failure]}
          </p>
        ) : null}
        <AskToSignIn onLogin={logIn} />
        <form onSubmit={submit} className="mt-6 flex flex-col gap-2">
          <p className="leading-relaxed text-muted-foreground">
            Or open the link that{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
              workstation login
            </code>{" "}
            prints in a terminal, or paste it here.
          </p>
          <Input
            value={pasted}
            onChange={(event) => {
              setPasted(event.target.value);
              setProblem(undefined);
            }}
            placeholder="http://127.0.0.1:…/login?code=…"
            aria-label="Login link"
            aria-invalid={problem !== undefined}
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-xs"
          />
          {problem !== undefined ? (
            <p className="text-xs text-destructive">{problem}</p>
          ) : null}
          <Button type="submit" variant="outline" className="mt-1">
            Sign in
          </Button>
        </form>
      </main>
    </div>
  );
}
