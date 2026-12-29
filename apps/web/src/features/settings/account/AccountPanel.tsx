// The devices that are signed in (Preferences › Connect a device), with sign-out for each and for all the others at once.

import type { Session, SessionList } from "@workstation/protocol";
import { Badge, Button, Hint, IconButton, Skeleton } from "@workstation/ui";
import { LaptopIcon, LogOutIcon, SmartphoneIcon } from "lucide-react";
import { useState } from "react";
import { agoInWords } from "@/lib/ago.ts";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { HERE, here } from "@/lib/window-words.ts";
import { useSignIns } from "@/state/core/sign-ins.ts";
import { shortClient } from "./format.ts";
import { signOut } from "./sign-out.ts";

const ICON = "size-4 shrink-0 text-muted-foreground";

const isPhone = ({ phone, client }: Session): boolean =>
  phone === true || /Android|iPhone|iPad/.test(client);

export function AccountPanel() {
  const {
    value,
    failed,
    reload: load,
  } = useFetched<SessionList>("/api/sessions", 5000, useSignIns());
  const sessions = value?.sessions;
  const [problem, setProblem] = useState<string>();
  const error =
    problem ??
    (failed ? "Could not load the list. Is Core running?" : undefined);

  const revoke = async (session: Session) => {
    const failure = await call("DELETE", `/api/sessions/${session.id}`);
    if (session.current) {
      window.location.assign("/");
      return;
    }
    setProblem(failure);
    load();
  };

  const allow = async (session: Session) => {
    setProblem(await call("POST", `/api/sessions/${session.id}/allow`));
    load();
  };

  const others = sessions?.filter((session) => !session.current) ?? [];
  const signOutOthers = async () => {
    for (const session of others)
      await call("DELETE", `/api/sessions/${session.id}`);
    load();
  };

  const now = Date.now();
  return (
    <section aria-label="Signed in" className="h-full">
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
              className="group/session flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-muted/50"
            >
              {isPhone(session) ? (
                <SmartphoneIcon aria-hidden="true" className={ICON} />
              ) : (
                <LaptopIcon aria-hidden="true" className={ICON} />
              )}
              <div className="min-w-0 flex-1">
                <Hint
                  label={session.client}
                  render={<p className="truncate font-medium" />}
                >
                  {shortClient(session)}
                  {session.current ? (
                    <Badge className="ml-2">{HERE}</Badge>
                  ) : null}
                  {session.waits ? (
                    <Badge className="ml-2">Cannot answer</Badge>
                  ) : null}
                </Hint>
                <p className="text-xs text-muted-foreground">
                  Signed in {agoInWords(session.createdAt, now)}, last seen{" "}
                  {agoInWords(session.lastSeenAt, now)}
                </p>
              </div>
              {session.waits && !session.current ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto"
                  onClick={() => void allow(session)}
                >
                  Allow
                </Button>
              ) : null}
              <IconButton
                danger
                label={session.current ? `Sign out of ${here}` : "Sign it out"}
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
