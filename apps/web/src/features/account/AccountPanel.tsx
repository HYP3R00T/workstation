// The signed-in browsers (Preferences › General), with sign-out for each and for all the others at once.
import type { Session, SessionList } from "@workstation/protocol";
import { Badge, Button, Hint, IconButton, Skeleton } from "@workstation/ui";
import { LogOutIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ago, shortClient } from "./format.ts";
import { signOut } from "./sign-out.ts";

export function AccountPanel() {
  const [sessions, setSessions] = useState<Session[] | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    const response = await fetch("/api/sessions").catch(() => undefined);
    if (response?.ok !== true) {
      setError("Could not load the list. Is Core running?");
      return;
    }
    setError(undefined);
    setSessions(((await response.json()) as SessionList).sessions);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (session: Session) => {
    const response = await fetch(`/api/sessions/${session.id}`, {
      method: "DELETE",
    }).catch(() => undefined);
    if (session.current) {
      window.location.assign("/");
      return;
    }
    if (response?.ok !== true) setError("Could not sign that browser out.");
    await load();
  };

  const others = sessions?.filter((session) => !session.current) ?? [];
  const signOutOthers = async () => {
    for (const session of others)
      await fetch(`/api/sessions/${session.id}`, { method: "DELETE" }).catch(
        () => undefined,
      );
    await load();
  };

  const now = Date.now();
  return (
    <section aria-label="Account" className="h-full">
      <div className="flex flex-col gap-3 px-3 pt-1 pb-4 text-sm">
        {error !== undefined ? (
          <p className="text-xs text-destructive">{error}</p>
        ) : null}
        {sessions === undefined && error === undefined ? (
          <div
            role="status"
            aria-label="Loading"
            className="flex flex-col gap-2"
          >
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : null}
        <ul className="flex flex-col gap-0.5">
          {sessions?.map((session) => (
            <li
              key={session.id}
              className="group/session flex items-center justify-between gap-3 rounded-lg px-3 py-2 hover:bg-muted/50"
            >
              <div className="min-w-0">
                <Hint
                  label={session.client}
                  render={<p className="truncate font-medium" />}
                >
                  {shortClient(session.client)}
                  {session.current ? (
                    <Badge className="ml-2">This browser</Badge>
                  ) : null}
                </Hint>
                <p className="text-xs text-muted-foreground">
                  Signed in {ago(session.createdAt, now)}, last seen{" "}
                  {ago(session.lastSeenAt, now)}
                </p>
              </div>
              <IconButton
                danger
                label={
                  session.current ? "Sign out of this browser" : "Sign it out"
                }
                side="left"
                onClick={() =>
                  void (session.current ? signOut() : revoke(session))
                }
                className="text-muted-foreground opacity-0 transition-opacity group-hover/session:opacity-100 group-focus-within/session:opacity-100 hover:bg-destructive/10 hover:text-destructive [@media(hover:none)]:opacity-100"
              >
                <LogOutIcon />
              </IconButton>
            </li>
          ))}
        </ul>
        {others.length === 0 ? null : (
          <div className="flex justify-end px-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void signOutOthers()}
            >
              <LogOutIcon />
              Sign out all others
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
