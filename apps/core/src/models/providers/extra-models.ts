// The models that do something other than chat: image models, which draw a picture, and decision models (pi calls them
// classifiers), which answer typed questions about some data with probabilities. Pi lists them beside its chat models;
// here Core keeps which of them the owner's sign-ins reach and which one each tool uses: the one picked in
// Preferences › Models & providers, else a sensible one of those there are.
import type { ExtraModelKind, ExtraModels } from "@workstation/protocol";
import { matchModel } from "../../agent/agents/be.ts";
import type { Models, ModelTypeMap } from "../engine/ai.ts";

/** Pi's name for each kind. */
const TYPES = { image: "image", decision: "classifier" } as const;
type ModelOf<K extends ExtraModelKind> = ModelTypeMap[(typeof TYPES)[K]];

/**
 * What "Automatic" prefers, best first; when none matches, the first model there is. A `:batch` model answers hours
 * later and a `:free` one may be cut off at any time, so neither is ever picked automatically while another is there.
 */
const PREFERRED: Record<ExtraModelKind, readonly RegExp[]> = {
  image: [/gemini-nano-banana/, /gemini-[\d.]+-flash-image$/, /gpt-image/],
  decision: [/jev-latest$/, /jev/, /gemini-decision/],
};
const LAST_RESORT = /:(batch|free)$/;

const NEEDS: Record<ExtraModelKind, string> = {
  image:
    "Needs an account with image models, such as OpenAI Codex (a ChatGPT sign-in), OpenRouter or Radius: connect one in Preferences, Models & providers",
  decision:
    "Needs an account with decision models, such as OpenRouter or OpenAI decisions (an OpenAI API key; a ChatGPT sign-in does not reach them): connect one in Preferences, Models & providers",
};

const refOf = (model: { provider: string; id: string }) =>
  `${model.provider}/${model.id}`;

/** The model "Automatic" uses among `models`, each "provider/model". */
export function automatic(
  kind: ExtraModelKind,
  refs: readonly string[],
): string | undefined {
  const steady = refs.filter((ref) => !LAST_RESORT.test(ref));
  const pool = steady.length > 0 ? steady : refs;
  for (const wanted of PREFERRED[kind]) {
    // The catalog lists a family's versions in order, so the last match is its newest.
    const found = pool.findLast((ref) => wanted.test(ref));
    if (found !== undefined) return found;
  }
  return pool[0];
}

export class ExtraModelChoice {
  readonly #models: Models;
  readonly #setting: (kind: ExtraModelKind) => string;
  #reachable: { [K in ExtraModelKind]: readonly ModelOf<K>[] } = {
    image: [],
    decision: [],
  };

  constructor(models: Models, setting: (kind: ExtraModelKind) => string) {
    this.#models = models;
    this.#setting = setting;
  }

  /** Reads again which models the sign-ins reach: when Core starts, and after a sign-in or a disconnect. */
  async refresh(): Promise<void> {
    const [image, decision] = await Promise.all([
      this.#models.getAvailableOfType(TYPES.image),
      this.#models.getAvailableOfType(TYPES.decision),
    ]);
    this.#reachable = { image, decision };
  }

  /** The model a call uses: the one it `asked` for by name, else the one the tool uses now; or why there is none. */
  chosen<K extends ExtraModelKind>(
    kind: K,
    asked?: string,
  ): { model: ModelOf<K> } | { missing: string } {
    const models: readonly ModelOf<K>[] = this.#reachable[kind];
    if (models.length === 0) return { missing: NEEDS[kind] };
    if (asked !== undefined && asked.trim() !== "") {
      const model = matchModel(asked, models);
      return model === undefined
        ? {
            missing: `No ${kind} model here is called ${asked}: list_models names them`,
          }
        : { model };
    }
    const picked = this.#setting(kind);
    const ref = picked === "" ? automatic(kind, models.map(refOf)) : picked;
    const model = models.find((item) => refOf(item) === ref);
    return model === undefined
      ? {
          missing: `${picked} is not available any more: choose another in Preferences, Models & providers`,
        }
      : { model };
  }

  /** Every reachable model of a kind. */
  reachable<K extends ExtraModelKind>(kind: K): readonly ModelOf<K>[] {
    return this.#reachable[kind];
  }

  /** Every reachable model of a kind, and the one in use, for Preferences. */
  list(kind: ExtraModelKind): ExtraModels {
    const chosen = this.chosen(kind);
    return {
      models: this.#reachable[kind].map((model) => ({
        provider: model.provider,
        id: model.id,
        name: model.name,
      })),
      ...("model" in chosen
        ? { using: refOf(chosen.model) }
        : { missing: chosen.missing }),
    };
  }
}
