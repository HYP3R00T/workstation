// Watches the plan of the Claude account in use. When as much of it is used as the owner set, or its limit is reached,
// it says so once, and with several accounts another one that has room answers from then on. A running answer ends on
// the account it began on.
import {
  claudeAccountName,
  type PlanNews,
  type SubscriptionUsage,
} from "@workstation/protocol";
import type { Logger } from "../../../base/logging/logger.ts";
import type { PreferencesStore } from "../../../base/preferences/store.ts";
import type { ActivityLog } from "../../../base/storage/activity-log.ts";
import type { Subscriptions } from "../../usage/subscriptions.ts";
import { CLAUDE_CODE } from "../models.ts";
import type { ClaudeProgram } from "../program.ts";

/** With switching off, it is still said from here on. */
const WARN_AT = 90;

type Options = {
  program: Pick<ClaudeProgram, "used" | "has" | "status" | "planUse">;
  preferences: Pick<PreferencesStore, "value" | "get" | "patch">;
  activity: Pick<ActivityLog, "add">;
  log: Logger;
};
type Meters = Pick<Subscriptions, "ofAccount" | "told">;

/** The window that is used most; undefined when nothing is known. */
const fullest = ({ windows }: SubscriptionUsage) =>
  windows
    .flatMap(({ usedPercent, ...window }) =>
      usedPercent === undefined ? [] : [{ ...window, usedPercent }],
    )
    .sort((a, b) => b.usedPercent - a.usedPercent)[0];

export class PlanWatch {
  readonly #options: Options;
  /** Set once they are open. */
  meters: Meters | undefined;
  /** Told when there is news. */
  onNews: () => void = () => {};
  /** Whether the owner chose this account for some conversation alone: a switch leaves those where they are. */
  chosen: (provider: string, account: string) => boolean = () => false;
  #news: PlanNews | undefined;
  /** The owner chose the account in use themselves. */
  #byHand = false;
  #moving = false;
  /** One at a time: a limit reached while another account is looked for waits for that. */
  #last: Promise<void> = Promise.resolve();

  constructor(options: Options) {
    this.#options = options;
  }

  /** From what share of a plan on it is full; undefined for other providers. */
  readonly switchAt = (provider: string): number | undefined =>
    provider === CLAUDE_CODE ? (this.#at ?? WARN_AT) : undefined;

  /** Claude Code's work stays there: nothing moves between it and pi by itself. */
  readonly stays = (provider: string): boolean => provider === CLAUDE_CODE;

  readonly accountOf = (provider: string): string =>
    provider === CLAUDE_CODE ? this.#options.program.used : "";

  /** Whether a provider has this account. */
  readonly has = (provider: string, account: string): boolean =>
    provider === CLAUDE_CODE && this.#options.program.has(account);

  readonly onHigh = (
    provider: string,
    { out, first }: { out: boolean; first: boolean },
  ): void => {
    if (provider !== CLAUDE_CODE) return;
    const from = this.accountOf(provider);
    // An account the owner just chose keeps answering, however much of it was used before.
    const stays = first && this.#byHand;
    this.#last = this.#last
      .then(() => this.#full(from, out, stays))
      .catch((error: unknown) =>
        this.#options.log.warn("could not look for another Claude account", {
          error,
        }),
      );
  };

  /** Another account answers now. */
  changed(): void {
    this.#byHand = !this.#moving;
  }

  /** For the workspace. */
  shown(): { planNews?: PlanNews } {
    return this.#news === undefined ? {} : { planNews: this.#news };
  }

  /** The share the owner set; undefined when they switch by hand alone. */
  get #at(): number | undefined {
    return (
      Number(this.#options.preferences.value("claudeCode.switchAt")) ||
      undefined
    );
  }

  async #full(from: string, out: boolean, stays: boolean): Promise<void> {
    const { program, preferences, activity } = this.#options;
    if (program.used !== from || this.meters === undefined) return;
    const { accounts } = await program.status();
    const others = accounts.filter(
      ({ id, signedIn, plan }) => id !== from && signedIn && plan !== undefined,
    );
    const next =
      stays || this.#at === undefined
        ? undefined
        : await this.#withRoom(others.map(({ id }) => id));
    // The owner chose another one meanwhile.
    if (program.used !== from) return;
    const nameOf = (id: string) => claudeAccountName(accounts, id);
    const usage = this.meters.ofAccount(CLAUDE_CODE, from, from);
    const window = fullest(usage);
    if (next !== undefined) {
      this.#moving = true;
      try {
        await preferences.patch({
          revision: preferences.get().revision,
          set: { "claudeCode.account": next === "" ? null : next },
        });
      } finally {
        this.#moving = false;
      }
      activity.add({
        at: Date.now(),
        kind: "switch",
        title: nameOf(from),
        model: nameOf(next),
        text: out ? "at its limit" : "nearly at its limit",
      });
    }
    const resetsAt = usage.out?.known ? usage.out.until : window?.resetsAt;
    const at = Date.now();
    this.#news = {
      id: String(at),
      account: nameOf(from),
      out,
      ...(window === undefined
        ? {}
        : { hours: window.hours, usedPercent: window.usedPercent }),
      ...(resetsAt === undefined ? {} : { resetsAt }),
      ...(next === undefined ? {} : { next: nameOf(next) }),
      ...(this.chosen(CLAUDE_CODE, from) ? { chosen: true } : {}),
      others: others.length,
    };
    this.onNews();
  }

  /** The one of these accounts with the most room, asked now; none where all are as full, or cannot say. */
  async #withRoom(ids: readonly string[]): Promise<string | undefined> {
    const { program, log } = this.#options;
    const asked = await Promise.all(
      ids.map(async (id) => {
        try {
          const windows = await program.planUse(id);
          this.meters?.told(CLAUDE_CODE, id, program.used, windows);
        } catch (error) {
          // What it said last still counts.
          log.warn("could not ask how much of a Claude plan is used", {
            error,
          });
        }
        const usage = this.meters?.ofAccount(CLAUDE_CODE, id, program.used);
        const used = usage === undefined ? undefined : fullest(usage);
        return usage?.out !== undefined || used === undefined
          ? []
          : [{ id, used: used.usedPercent }];
      }),
    );
    const at = this.#at ?? 0;
    return asked
      .flat()
      .filter(({ used }) => used < at)
      .sort((a, b) => a.used - b.used)[0]?.id;
  }
}
