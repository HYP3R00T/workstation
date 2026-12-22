// Searching what was said in conversations.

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
