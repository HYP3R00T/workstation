// New mail, through the owner's own connection to Gmail (agent/tools/server/services.ts). Only who wrote, about what and when
// is read here, never the text. Names of its tool and fields: developers.google.com/workspace/gmail/api/reference/mcp.
import { type Found, Offline, quoted } from "./found.ts";

/** Asks one of the owner's connected servers, and gives the data it answers. */
export type AskServer = (
  key: string,
  tool: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

export const MAIL_SERVER = "mcp:own/gmail";
const MOST_PAGES = 4;

type Message = {
  id?: string;
  subject?: string;
  sender?: string;
  date?: string;
  labelIds?: string[];
};
type Answer = {
  threads?: { id?: string; messages?: Message[] }[];
  nextPageToken?: string;
};

/** The newest message of each thread in the inbox of the last week, of those that `match`, a search as in Gmail. */
export async function lookInMail(
  ask: AskServer,
  match: string | undefined,
): Promise<Found[]> {
  const found: (Found & { at: number })[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MOST_PAGES; page += 1) {
    const answer = (await ask(MAIL_SERVER, "search_threads", {
      query: `in:inbox newer_than:7d${match === undefined ? "" : ` (${match})`}`,
      pageSize: 50,
      view: "THREAD_VIEW_SUMMARY",
      ...(pageToken === undefined ? {} : { pageToken }),
    }).catch((error: unknown) => {
      const said = error instanceof Error ? error.message : String(error);
      if (
        /fetch failed|tim(?:ed|e) ?out|network|E[A-Z]*(?:CONN|NOTFOUND|AGAIN)/i.test(
          said,
        )
      )
        throw new Offline("Gmail could not be reached.");
      throw error;
    })) as Answer;
    for (const { id: thread, messages = [] } of answer.threads ?? [])
      for (const { id, subject, sender, date, labelIds = [] } of messages) {
        // An agent writes as the owner: its answer would start the next run, and so on.
        if (
          id === undefined ||
          labelIds.some((own) => /^(SENT|DRAFT)$/.test(own))
        )
          continue;
        found.push({
          id,
          at: Date.parse(date ?? "") || 0,
          line: `${quoted(subject)} from ${quoted(sender)}, thread ${quoted(thread)}`,
        });
      }
    pageToken = answer.nextPageToken;
    if (pageToken === undefined || pageToken === "") break;
  }
  return found.sort((a, b) => b.at - a.at);
}
