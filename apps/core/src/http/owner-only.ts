// What takes more than the owner token. A program that can read the token can sign in (`workstation chat`, a script, the
// look an agent takes at a studio's screen), and none of them is the owner pressing something. So such a sign-in, until
// the owner allows it in a window of theirs, may change only what is listed here. The same goes for a new browser or app
// while another is open: a script can pretend to be one. Everything else is, or may be, a yes of the owner's: answers on cards, permissions of
// studios, tools, hooks, widgets and computers, settings, secrets, sign-ins, updates and restores. A route made later is
// refused too, until it is listed. The check itself is `ownersYes` (router.ts).

/** The changes a sign-in may make that gives no yes. */
export const FOR_PROGRAMS: ReadonlySet<string> = new Set([
  "POST /api/session/page",
  "POST /api/client-errors",
  "POST /api/logout",
  // Asking the owner to be allowed.
  "POST /api/session/ask",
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
