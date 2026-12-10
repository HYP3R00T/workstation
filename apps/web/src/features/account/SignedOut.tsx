// The signed-out page: why a login link failed, and a field to paste a link or code into.
import type { LoginFailure } from "@workstation/protocol";
import { AlertTriangleIcon, KeyRoundIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";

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
    window.location.assign(`/login?code=${encodeURIComponent(code)}`);
  };

  return (
    <div className="grid min-h-svh place-items-center bg-sidebar p-4 text-foreground">
      <main className="w-full max-w-md rounded-2xl border bg-background p-7 text-sm shadow-sm">
        <span className="mb-4 grid size-10 place-items-center rounded-xl border bg-muted/50">
          <KeyRoundIcon className="size-5 text-muted-foreground" />
        </span>
        <h1 className="mb-1 text-lg font-semibold">Sign in to Workstation</h1>
        <p className="mb-5 leading-relaxed text-muted-foreground">
          Core gives out one-time login links. It prints one when it starts, and{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
            mise run login
          </code>{" "}
          prints a new one. Open the link, or paste it here.
        </p>
        {failure !== undefined ? (
          <p
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
          >
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            {FAILURES[failure]}
          </p>
        ) : null}
        <form onSubmit={submit} className="flex flex-col gap-2">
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
          <Button type="submit" className="mt-1">
            Sign in
          </Button>
        </form>
      </main>
    </div>
  );
}
