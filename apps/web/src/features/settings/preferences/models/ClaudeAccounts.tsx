// Preferences › Models & providers › Claude Code: the Claude accounts agents can answer with, one row each, with a dot on
// the one that does. The status bar switches between them. Each is signed in to by Claude Code itself, in the terminal
// panel; Workstation only starts that.
import {
  type ClaudeCodeAccount,
  claudeAccountName,
} from "@workstation/protocol";
import {
  Badge,
  Button,
  ChosenDot,
  ErrorLine,
  IconButton,
  Input,
  SettingsRow,
} from "@workstation/ui";
import {
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AccountPlan } from "@/components/AccountPlan.tsx";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { runInTerminal } from "@/features/apps/terminal/terminals.ts";
import { call } from "@/lib/api.ts";
import { useClaudeAccount } from "@/state/settings/programs.ts";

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
  const { account: used } = useClaudeAccount();
  const [error, setError] = useState<string>();
  const [naming, setNaming] = useState<string>();
  /** Whose email shows: none until asked, as the screen may be shared. */
  const [shown, setShown] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const waiting = accounts.some(({ signIn }) => signIn !== undefined);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  const change = async (method: string, path: string, body?: unknown) => {
    setError(await call(method, `/api/claude-code/${path}`, body));
    reload();
  };
  const remove = (one: ClaudeCodeAccount) =>
    setConfirm({
      title: `Sign out of ${claudeAccountName(accounts, one.id)}?`,
      description:
        one.id === ""
          ? "Your terminal's `claude` uses this account too and will ask you to sign in again."
          : "Your conversations stay. To use it again, add it and sign in.",
      confirm: "Sign out",
      run: async () => {
        const problem = await call("DELETE", "/api/claude-code/accounts", {
          id: one.id,
        });
        reload();
        return problem;
      },
    });
  const rename = (one: ClaudeCodeAccount, name: string) => {
    setNaming(undefined);
    if (name.trim() !== (one.name ?? ""))
      void change("PUT", "account-name", { id: one.id, name });
  };
  return (
    <>
      <SettingsRow
        label={accounts.length > 1 ? "Claude accounts" : "Claude account"}
        data-setting="claudeCode.account"
        info="Add another account of yours, such as one for work, and switch between them in the status bar. Claude Code signs in and keeps the sign-in; Workstation never sees it. Conversations go on when you switch."
        hint={<ErrorLine>{error}</ErrorLine>}
      >
        <IconButton
          label="Add an account"
          disabled={accounts.some(
            ({ id, signIn }) => id !== "" && signIn !== undefined,
          )}
          onClick={() => void change("POST", "accounts")}
        >
          <PlusIcon />
        </IconButton>
      </SettingsRow>
      {accounts.map((one, at) => (
        <SettingsRow
          key={one.id}
          indent
          lead={<AccountPlan account={one} />}
          label={claudeAccountName(accounts, one.id)}
          hint={
            one.signedIn
              ? shown === one.id
                ? one.account
                : undefined
              : one.signIn === undefined
                ? "Run `claude` in a terminal and sign in there."
                : "Sign in opens Claude Code's own sign-in in the terminal. Pick the other account in the browser."
          }
          badges={
            <>
              {one.id === used && accounts.length > 1 ? (
                <ChosenDot label="In use" />
              ) : null}
              {one.signedIn ? null : (
                <Badge variant="destructive">Not signed in</Badge>
              )}
            </>
          }
        >
          {naming === one.id ? (
            <Input
              aria-label="Name of this account"
              defaultValue={one.name ?? ""}
              placeholder={`Account ${at + 1}`}
              maxLength={60}
              autoFocus
              onBlur={(event) => rename(one, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") setNaming(undefined);
              }}
              className="h-8 text-xs"
            />
          ) : (
            <div className="flex items-center gap-1">
              {one.account === undefined ? null : (
                <IconButton
                  label={shown === one.id ? "Hide the email" : "Show the email"}
                  onClick={() =>
                    setShown(shown === one.id ? undefined : one.id)
                  }
                >
                  {shown === one.id ? <EyeOffIcon /> : <EyeIcon />}
                </IconButton>
              )}
              <IconButton label="Rename" onClick={() => setNaming(one.id)}>
                <PencilIcon />
              </IconButton>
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
              {one.id === "" && !one.signedIn ? null : (
                <IconButton
                  label="Sign out and remove"
                  onClick={() => remove(one)}
                >
                  <Trash2Icon />
                </IconButton>
              )}
            </div>
          )}
        </SettingsRow>
      ))}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </>
  );
}
