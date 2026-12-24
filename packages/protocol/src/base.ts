// The version, the errors and the small shapes the other files share.
import { z } from "zod";

/** Protocol version, sent in every snapshot. A client that sees another major version reloads. */
export const PROTOCOL_VERSION = 1;

/** Entry numbers are Durable's entry IDs: positive integers that only grow. */
export const EntryNumber = z.number().int().positive();

/** A piece of text that may have been cut for transfer. `length` is the full length in characters. */
export const Text = z.object({
  text: z.string(),
  truncated: z.boolean(),
  length: z.number().int().nonnegative(),
});

export type Text = z.infer<typeof Text>;

/** Durable's conversation IDs: positive integers. */
export const ConversationId = z.number().int().positive();

export const Name = z.string().trim().min(1, "Give it a name.").max(120);

export const Instructions = z.string().max(20_000);

export const Folders = z
  .array(z.string().trim().min(1).max(4096))
  .min(1, "Add a folder.")
  .max(20);

/** `POST /api/client-errors`: a screen of the web app failed to draw; Core writes it to its log. */
export const ClientError = z.object({
  /** Which part of the screen: app, main, sidebar or panel. */
  where: z.string().trim().min(1).max(40),
  message: z.string().max(2000),
  stack: z.string().max(8000).optional(),
});

export type ClientError = z.infer<typeof ClientError>;

export const ErrorBody = z.object({ error: z.string() });

export type ErrorBody = z.infer<typeof ErrorBody>;
