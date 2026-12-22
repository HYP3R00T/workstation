// The model Core uses for its own small jobs: naming conversations, keeping notes after a turn, and decisions when no
// account has a decision model. It is the one picked in Preferences › Models & providers, else a small, cheap one of the
// owner's accounts: from a subscription before a paid key, and from the owner's picker before the rest.
import type { BackgroundModel } from "@workstation/protocol";
import { BACKGROUND_OFF } from "@workstation/protocol/settings";
import type { Models } from "../engine/ai.ts";
import { newestOf } from "./versions.ts";

type ChatModel = Awaited<ReturnType<Models["getAvailable"]>>[number];

/** The small families of the providers, best first. The end of a name, so no `:batch`, `:free` or dated one matches. */
const SMALL = [
  /haiku-[\d.-]+$/,
  /gpt-[\d.]+-luna$/,
  /-flash$/,
  /-(mini|small|nano|flash-lite|flash-latest|small-latest)$/,
];

const refOf = (model: { provider: string; id: string }) =>
  `${model.provider}/${model.id}`;

/** The model "Automatic" uses among `refs` ("provider/model"): the newest small one of the best group that has one. */
export function smallModel(
  refs: readonly string[],
  picker: readonly string[],
  subscribed: (provider: string) => boolean,
): string | undefined {
  const rank = (ref: string) =>
    (subscribed(ref.slice(0, ref.indexOf("/"))) ? 0 : 2) +
    (picker.includes(ref) ? 0 : 1);
  for (const group of [0, 1, 2, 3]) {
    const pool = refs.filter((ref) => rank(ref) === group);
    for (const family of SMALL) {
      const found = newestOf(family, pool);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

type BackgroundOptions = {
  models: Models;
  /** The owner's setting: empty for automatic, "off", or a provider/model. */
  setting: () => string;
  picker: () => readonly string[];
  isSubscription: (provider: string) => Promise<boolean>;
  /** The provider that ships with Workstation and only answers with what was typed: never picked automatically. */
  builtin: string;
};

export class BackgroundChoice {
  readonly #options: BackgroundOptions;
  #reachable: readonly ChatModel[] = [];
  #subscribed: ReadonlySet<string> = new Set();

  constructor(options: BackgroundOptions) {
    this.#options = options;
  }

  /** Reads again which models the sign-ins reach: when Core starts, and after a sign-in or a disconnect. */
  async refresh(): Promise<void> {
    const reachable = await this.#options.models.getAvailable();
    const subscribed = new Set<string>();
    for (const provider of new Set(reachable.map((model) => model.provider)))
      if (await this.#options.isSubscription(provider))
        subscribed.add(provider);
    this.#reachable = reachable;
    this.#subscribed = subscribed;
  }

  /** The model in use, or why there is none. */
  chosen(): { model: ChatModel } | { missing: string } {
    const picked = this.#options.setting().trim();
    if (picked === BACKGROUND_OFF)
      return {
        missing:
          "The background model is off: choose one in Preferences, Models & providers",
      };
    const find = (ref: string) =>
      this.#reachable.find((model) => refOf(model) === ref);
    if (picked !== "") {
      const model = find(picked);
      return model === undefined
        ? {
            missing: `${picked} is not available any more: choose another background model in Preferences, Models & providers`,
          }
        : { model };
    }
    const { builtin, picker } = this.#options;
    const own = this.#reachable.filter((model) => model.provider !== builtin);
    const small = smallModel(own.map(refOf), picker(), (provider) =>
      this.#subscribed.has(provider),
    );
    // No small one by name: the cheapest the owner picked.
    const [cheapest] = own
      .filter((model) => picker().includes(refOf(model)))
      .sort((a, b) => a.cost.output - b.cost.output);
    const model = small === undefined ? cheapest : find(small);
    return model === undefined
      ? {
          missing:
            "Needs an account with a small chat model, or a model in your picker: choose one in Preferences, Models & providers",
        }
      : { model };
  }

  /** What Preferences shows. */
  info(): BackgroundModel {
    const chosen = this.chosen();
    return "model" in chosen
      ? { using: refOf(chosen.model) }
      : { missing: chosen.missing };
  }
}
