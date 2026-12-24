// Searching what was said in conversations, and taking one out as a file.
import * as z from "zod";

/** A message or an answer that matches, with where it is. */
export type FoundLine = {
  conversationId: number;
  entryId: number;
  role: "user" | "assistant";
  at: number | undefined;
  /** The words around the match, on one line, each matched word between « and ». */
  snippet: string;
  /** The conversation's title. */
  title: string;
  project?: string;
};

/** A note or a document that matches, by its name or by what it says. */
export type FoundPage = {
  path: string;
  name: string;
  project?: string;
  line: number;
  /** As in `FoundLine`. */
  snippet: string;
};

/** A conversation as a document, without secrets. */
export type ExportedConversation = {
  title: string;
  /** A file name without its ending. */
  name: string;
  /** Pictures are `![Picture](picture:<message>/<n>)`. */
  markdown: string;
};

/** `GET /api/search/meaning`, and what `PUT` with `on` answers: search by meaning, which needs a file of its own. */
export type MeaningSearch = {
  on: boolean;
  /** How large what it needs is. */
  bytes: number;
  /** How much of it is here, 0 to 1, while it is on its way. */
  getting?: number;
  problem?: string;
};

export const SetMeaningSearch = z.object({ on: z.boolean() });
