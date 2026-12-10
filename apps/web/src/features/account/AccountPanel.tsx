// The Account panel: the signed-in browsers, with revoke and sign-out.
import type { Session, SessionList } from "@workstation/protocol";
import { LogOutIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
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

  const now = Date.now();
  return (
    <section aria-label="Account" className="h-full">
      <div className="flex flex-col gap-3 px-3 pt-1 pb-4 text-sm">
        <p className="text-xs text-muted-foreground">
          The browsers signed in to this Core. Revoking one signs it out there.
        </p>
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
              className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 hover:bg-muted/50"
            >
              <div className="min-w-0">
                <p className="truncate font-medium" title={session.client}>
                  {shortClient(session.client)}
                  {session.current ? (
                    <Badge className="ml-2">This browser</Badge>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  Signed in {ago(session.createdAt, now)}, last seen{" "}
                  {ago(session.lastSeenAt, now)}
                </p>
              </div>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void revoke(session)}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                {session.current ? "Sign out" : "Revoke"}
              </Button>
            </li>
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => void signOut()}
        >
          <LogOutIcon />
          Sign out of this browser
        </Button>
      </div>
    </section>
  );
}
