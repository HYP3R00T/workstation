// Offers to make something of work that repeats: the owner asks for the same in several conversations, and a card in the
// Inbox offers to have a skill, a tool, a hook or a workflow made. A decision model says which requests are the same
// where one is connected, else the words they share do. Offers are rare on purpose.
// docs/develop/learning.md.
import type { Proposal } from "@workstation/protocol";
import { HostPart } from "../host/part.ts";
import {
  type Moment,
  mayRepeat,
  requestsIn,
  requestsToJudge,
} from "./learning.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** How far back it counts, how long after one offer the next may come, and when one put off may come again. */
const COUNTED = 30 * DAY;
const APART = 7 * DAY;
const AGAIN = 60 * DAY;

export class Offers extends HostPart {
  #timer: NodeJS.Timeout | undefined;
  /** What a model was last asked about, so the same is not asked again. */
  #judged = "";

  /** Looks now and then whether there is something to offer, or a review is due; not while Core is busy starting. */
  start(): void {
    const look = () =>
      void Promise.all([this.offer(), this.host.workReview.due()]).catch(
        (error: unknown) =>
          this.env.log.warn("could not learn from past work", { error }),
      );
    this.#timer = setTimeout(() => {
      look();
      this.#timer = setInterval(look, HOUR).unref();
    }, 60_000).unref();
  }

  stop(): void {
    clearTimeout(this.#timer);
  }

  /** Makes one offer, when there is something to offer and none was made lately. */
  async offer(): Promise<Proposal | undefined> {
    const now = Date.now();
    const offers = (this.store.state.proposals ?? []).filter(
      ({ offer }) => offer !== undefined,
    );
    if (
      !this.env.offers() ||
      offers.some(
        ({ state, createdAt }) =>
          state === "pending" || now - createdAt < APART,
      )
    )
      return undefined;
    await this.host.search.searchConversations("", {});
    const since = now - COUNTED;
    // Counted first without asking who wrote each, then again with the owner's own words only.
    if (requestsToJudge(this.env.search?.said(since) ?? []) === undefined)
      return undefined;
    const asked = (
      await this.#requests(
        await this.host.workReview.ownerSaid(since, () => true),
      )
    ).find(
      ({ signal }) =>
        !offers.some(
          ({ because, state, never, decidedAt = 0 }) =>
            because !== undefined &&
            mayRepeat(because.text, signal.text) &&
            (state === "applied" || never || now - decidedAt < AGAIN),
        ),
    );
    if (asked === undefined) return undefined;
    const { conversations, ...because } = asked.signal;
    return this.host.proposals.propose({
      target: "",
      offer: `I have asked for this in ${conversations} conversations lately, last as: "${because.text}"\n\nMake something of it, so that I need not explain it again. Read the skill workstation, look at how it was done before, and tell me first what you would make and for where.`,
      because,
      reason: `You asked for this in ${conversations} conversations.`,
      conversationId: asked.last.conversation,
    });
  }

  /** What the owner asked for again and again, by what it means when a decision model is there to say. */
  async #requests(
    said: readonly Moment[],
  ): Promise<ReturnType<typeof requestsIn>> {
    const ask = requestsToJudge(said);
    if (ask === undefined) return [];
    const { about, questions, answered } = ask;
    if (about === this.#judged) return [];
    const answers = await this.host.background.judge(undefined, {
      about,
      questions,
    });
    if (answers === undefined) return requestsIn(said);
    this.#judged = about;
    return answered(answers);
  }
}
