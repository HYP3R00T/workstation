// Preferences › Models & providers › Claude Code: the Claude accounts agents can answer with, one row each, and which one does. Each is
// signed in to by Claude Code itself, in the terminal panel; Workstation only starts that.
import type { ClaudeCodeAccount } from "@workstation/protocol";
import {
  Badge,
  Button,
  ErrorLine,
  IconButton,
  SettingsRow,
} from "@workstation/ui";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { runInTerminal } from "@/features/terminal/panel.ts";
import { call } from "@/lib/api.ts";
import { useClaudeAccount } from "@/state/mode.ts";

/** How often to look whether a new account was signed in to. */
const LOOK_MS = 4000;

export function ClaudeAccounts({
  accounts,
  reload,
}: {
  accounts: readonly ClaudeCodeAccount[];
  /** Reads them from Core once more, which asks anew about those nobody is signed in to. */
  reload: () => void;
}) {
  const { account: used, setAccount } = useClaudeAccount();
  const [error, setError] = useState<string>();
  const waiting = accounts.some(({ signIn }) => signIn !== undefined);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  const change = async (method: string, path = "") => {
    setError(await call(method, `/api/claude-code/accounts${path}`));
    reload();
  };
  return (
    <>
      <SettingsRow
        label={accounts.length > 1 ? "Claude accounts" : "Claude account"}
        data-setting="claudeCode.account"
        info="Add another account of yours, such as one for work, and switch between them here or in the status bar. Claude Code signs in and keeps the sign-in; Workstation never sees it. Conversations go on when you switch."
        hint={<ErrorLine>{error}</ErrorLine>}
      >
        <IconButton
          label="Add an account"
          disabled={waiting}
          onClick={() => void change("POST")}
        >
          <PlusIcon />
        </IconButton>
      </SettingsRow>
      {accounts.map((one) => (
        <SettingsRow
          key={one.id}
          indent
          label={one.account ?? (one.id === "" ? "Your terminal's" : "New")}
          hint={
            one.signedIn
              ? undefined
              : one.id === ""
                ? "Run `claude` in a terminal and sign in there."
                : "Sign in opens Claude Code's own sign-in in the terminal. Pick the other account in the browser."
          }
          badges={
            <Badge variant={one.signedIn ? "secondary" : "destructive"}>
              {one.signedIn ? (one.plan ?? "API key") : "Not signed in"}
            </Badge>
          }
        >
          <div className="flex items-center gap-1">
            {one.id === used ? (
              <span className="px-3 text-xs text-muted-foreground">In use</span>
            ) : one.signedIn ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAccount(one.id)}
              >
                Use
              </Button>
            ) : null}
            {one.signIn === undefined ? null : (
              <Button
                size="sm"
                onClick={() =>
                  runInTerminal({
                    command: one.signIn ?? "",
                    title: "Claude sign-in",
                    cwd: undefined,
                  })
                }
              >
                Sign in
              </Button>
            )}
            {one.id === "" || one.id === used ? null : (
              <IconButton
                label="Sign out and remove"
                onClick={() => void change("DELETE", `/${one.id}`)}
              >
                <Trash2Icon />
              </IconButton>
            )}
          </div>
        </SettingsRow>
      ))}
    </>
  );
}
