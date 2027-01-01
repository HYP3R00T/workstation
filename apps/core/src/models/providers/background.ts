// The model Core uses for its own small jobs: naming conversations, keeping notes after a turn, and decisions when no
// account has a decision model. It is the one picked in Preferences, else a small, cheap one of the
// owner's accounts: from a subscription before a paid key, and from the owner's picker before the rest. Learning has a
// choice of its own of the same kind, where the lowest price decides among those.
import type { BackgroundModel } from "@workstation/protocol";
import { BACKGROUND_OFF } from "@workstation/protocol/settings";
import type { Models } from "../engine/ai.ts";
import { programOf } from "../programs/programs.ts";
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

/** The models "Automatic" chooses from among `refs` ("provider/model"): the newest of each small family, of the best group that has one. */
export function smallModels(
  refs: readonly string[],
  picker: readonly string[],
  subscribed: (provider: string) => boolean,
): string[] {
  const rank = (ref: string) =>
    (subscribed(ref.slice(0, ref.indexOf("/"))) ? 0 : 2) +
    (picker.includes(ref) ? 0 : 1);
  for (const group of [0, 1, 2, 3]) {
    const pool = refs.filter((ref) => rank(ref) === group);
    const found = SMALL.flatMap((family) => newestOf(family, pool) ?? []);
    if (found.length > 0) return found;
  }
  return [];
}

type BackgroundOptions = {
  models: Models;
  /** The owner's setting: empty for automatic, "off", or a provider/model. */
  setting: () => string;
  picker: () => readonly string[];
  isSubscription: (provider: string) => Promise<boolean>;
  /** The provider that ships with Workstation and only answers with what was typed: never picked automatically. */
  builtin: string;
  /** The model new conversations start with: those of its program are chosen before the other's. */
  beside?: () => { provider: string };
  /** Of the small ones, the lowest price is chosen, not the best family. */
  cheapest?: true;
  /** What is used when there is no small one. */
  otherwise?: () => { model: ChatModel } | { missing: string };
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
        missing: `The background model is off: choose one in Preferences, Models & providers`,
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
    const all = this.#reachable.filter((model) => model.provider !== builtin);
    const beside = this.#options.beside?.();
    const near = all.filter(
      (model) => beside === undefined || programOf(model) === programOf(beside),
    );
    const own = near.length > 0 ? near : all;
    const byPrice = (a: ChatModel, b: ChatModel) =>
      a.cost.output - b.cost.output;
    const small = smallModels(own.map(refOf), picker(), (provider) =>
      this.#subscribed.has(provider),
    ).flatMap((ref) => find(ref) ?? []);
    if (this.#options.cheapest === true) small.sort(byPrice);
    if (small.length === 0 && this.#options.otherwise !== undefined)
      return this.#options.otherwise();
    // No small one by name: the cheapest the owner picked.
    const [cheapest] = own
      .filter((model) => picker().includes(refOf(model)))
      .sort(byPrice);
    const model = small[0] ?? cheapest;
    return model === undefined
      ? {
          missing: `Needs an account with a small chat model, or a model in your picker: choose one in Preferences, Models & providers`,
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

/** The model for Core's small jobs, and the one that learns: off with the first unless one was picked for it. */
export function smallModelChoices(
  options: Omit<BackgroundOptions, "setting" | "cheapest" | "otherwise">,
  setting: (key: "models.background" | "learning.model") => string,
): { background: BackgroundChoice; learner: BackgroundChoice } {
  const background = new BackgroundChoice({
    ...options,
    setting: () => setting("models.background"),
  });
  const learner = new BackgroundChoice({
    ...options,
    setting: () =>
      setting("learning.model") ||
      (setting("models.background") === BACKGROUND_OFF ? BACKGROUND_OFF : ""),
    cheapest: true,
    otherwise: () => background.chosen(),
  });
  return { background, learner };
}
