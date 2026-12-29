// Connecting a device: the ways in besides this computer's own address, the code for a phone, the link for a computer.
import { z } from "zod";

/** What is missing before Tailscale can hand on what a phone asks, and what the owner does about it. */
export const TailscaleNeed = z.object({
  what: z.enum([
    "install",
    "start",
    "sign-in",
    "https",
    "funnel",
    "port",
    "rights",
    "failed",
  ]),
  /** In words, for the owner. */
  text: z.string(),
  /** What they run in a terminal. */
  command: z.string().optional(),
  /** Where they go. */
  link: z.string().optional(),
});
export type TailscaleNeed = z.infer<typeof TailscaleNeed>;

/** `GET /api/connect`. */
export const ConnectState = z.object({
  /** What this computer is called. */
  name: z.string(),
  /** Browsers may sign in. */
  web: z.boolean(),
  home: z.object({
    on: z.boolean(),
    /** Each as `address:port`. */
    addresses: z.array(z.string()),
    /** Why it does not answer though it is on. */
    problem: z.string().optional(),
    /** What the owner runs once, when this computer's firewall may block it. */
    firewall: z.string().optional(),
  }),
  away: z.object({
    /** The address, while Core answers to it. */
    address: z.string().optional(),
    need: TailscaleNeed.optional(),
  }),
});
export type ConnectState = z.infer<typeof ConnectState>;

/**
 * `PUT /api/connect/home` and `PUT /api/connect/away`; and `PUT /api/connect/open`, which says that the page to connect a
 * device is open: again every half minute, while it is.
 */
export const ConnectSwitch = z.object({ on: z.boolean() });
export type ConnectSwitch = z.infer<typeof ConnectSwitch>;

/** `POST /api/connect/code`: the link for a phone's QR code. It is the owner's yes to that phone. */
export const ConnectCode = z.object({ url: z.string(), expiresAt: z.number() });
export type ConnectCode = z.infer<typeof ConnectCode>;

/** `POST /api/connect-setup`: what the command asks with the owner token. */
export const ConnectSetup = z.object({
  home: z.boolean().optional(),
  away: z.boolean().optional(),
  /** A link too. The phone that uses it waits for Allow in a window. */
  code: z.boolean().optional(),
});
export type ConnectSetup = z.infer<typeof ConnectSetup>;

export const ConnectSetUp = z.object({
  state: ConnectState,
  code: ConnectCode.optional(),
});
export type ConnectSetUp = z.infer<typeof ConnectSetUp>;

/** `GET /api/connect/addresses`: where a device that is signed in finds this computer now. */
export const ConnectAddresses = z.object({
  name: z.string(),
  home: z.array(z.string()),
  pin: z.string().optional(),
  away: z.string().optional(),
});
export type ConnectAddresses = z.infer<typeof ConnectAddresses>;
