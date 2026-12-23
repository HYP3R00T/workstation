// What takes more than the owner token. A program that can read the token can sign in (`workstation chat`, a script, the
// look an agent takes at a studio's screen), and none of them is the owner pressing something. So such a sign-in may
// change only what is listed here. Everything else is, or may be, a yes of the owner's: answers on cards, permissions of
// studios, tools, hooks, widgets and computers, settings, secrets, sign-ins, updates and restores. A route made later is
// refused too, until it is listed.
import type { IncomingMessage } from "node:http";
import type { SessionInfo } from "../auth/auth.ts";
import { RequestError } from "../shared/errors.ts";

/** The changes a program may make with the owner token alone. */
export const FOR_PROGRAMS: ReadonlySet<string> = new Set([
  "POST /api/session/page",
  "POST /api/client-errors",
  "POST /api/logout",
  // Talking. What it says asks for work and approves nothing (`via` in the protocol's provenance.ts).
  "POST /api/conversations/:n/messages",
  "POST /api/conversations/:n/stop",
  "DELETE /api/conversations/:n/queued/:n",
  // `workstation preview`.
  "POST /api/previews",
  "POST /api/previews/:id/open",
  "DELETE /api/previews/:id",
  // Trying a studio's screen: what is in it runs in the studio's sandbox, with what the owner agreed to.
  "POST /api/studios/:id/open",
  "POST /api/studios/:id/actions/:name",
  "POST /api/studios/:id/undo",
  "POST /api/studios/:id/jobs/:n/stop",
]);

/** Whether what a sign-in says and presses is the owner's word. */
export const isOwners = (session: SessionInfo): boolean =>
  session.kind !== "command";

/** Refuses a change that is the owner's to make, for a sign-in that is not them. */
export function refuseProgram(
  { method }: IncomingMessage,
  session: SessionInfo,
  route: string,
): void {
  if (method === "GET" || isOwners(session) || FOR_PROGRAMS.has(route)) return;
  throw new RequestError(
    403,
    "Only you can do this, in the Workstation app. A program that signed in with the owner key can read and chat, and cannot give your yes.",
  );
}
