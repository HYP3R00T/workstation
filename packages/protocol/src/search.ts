// Searching what was said in conversations, and taking one out as a file.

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

/** A conversation as a document, without secrets. */
export type ExportedConversation = {
  title: string;
  /** A file name without its ending. */
  name: string;
  /** Pictures are `![Picture](picture:<message>/<n>)`. */
  markdown: string;
};
