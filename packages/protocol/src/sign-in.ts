// Signing in to Workstation, and the devices signed in.
import { z } from "zod";

/** `POST /api/login-links`, with the owner token as a bearer token. */
export const LoginLink = z.object({ url: z.string(), expiresAt: z.number() });

export type LoginLink = z.infer<typeof LoginLink>;

/** A signed-in browser. `client` is what the browser called itself (its user agent). */
export const Session = z.object({
  id: z.string(),
  client: z.string(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
  expiresAt: z.number(),
  /** True for the browser asking. */
  current: z.boolean(),
  /** The page is a preview's: a page on the owner's conversations, or a copy that they or an agent started. */
  preview: z.enum(["page", "mine", "agent"]).optional(),
});

export type Session = z.infer<typeof Session>;

/** `GET /api/sessions`, newest first. */
export const SessionList = z.object({ sessions: z.array(Session) });

export type SessionList = z.infer<typeof SessionList>;

/** Why a login link did not sign in, as `/?login=<reason>` tells the page. */
export const LoginFailure = z.enum([
  "invalid",
  "expired",
  "used",
  "rate_limited",
]);

export type LoginFailure = z.infer<typeof LoginFailure>;

/** `POST /api/session/page`: the key the page made, which it sends with every change in `x-workstation-page`. The first one holds. */
export const PageKey = z.object({ key: z.string().min(32).max(200) });
export type PageKey = z.infer<typeof PageKey>;
