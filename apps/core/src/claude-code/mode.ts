// Which program answers in this Workstation: Pi with the owner's providers, or the installed Claude Code. It is one
// setting for everything. What a conversation or a project is set to is kept as it was, and read for the mode it is in
// now, so changing the mode back brings every choice back.
import type { ModelRef } from "@workstation/protocol";
import type { MutableModels } from "../engine/ai.ts";
import { CLAUDE_CODE, MODELS } from "./models.ts";

/**
 * Tools of Workstation's whose work Claude Code does itself: it finds and loads tools, runs no commands on the side, and
 * sums up a long conversation.
 */
const DONE_BY_CLAUDE = new Set([
  "abilities",
  "commands",
  "list_models",
  "start_afresh",
]);
const GROUPS_OF_PI = new Set(["codemode"]);

export class Mode {
  readonly #runsOn: () => unknown;
  readonly #model: () => unknown;

  constructor(runsOn: () => unknown, model: () => unknown) {
    this.#runsOn = runsOn;
    this.#model = model;
  }

  get claude(): boolean {
    return this.#runsOn() === CLAUDE_CODE;
  }

  /** What a new conversation starts with on Claude Code. */
  get model(): ModelRef {
    const chosen = String(this.#model() ?? "");
    return {
      provider: CLAUDE_CODE,
      modelId: MODELS.includes(chosen) ? chosen : (MODELS[0] as string),
    };
  }

  /** The model picker's list on Claude Code. */
  get picker(): string[] {
    return MODELS.map((id) => `${CLAUDE_CODE}/${id}`);
  }

  has({ provider }: Pick<ModelRef, "provider">): boolean {
    return (provider === CLAUDE_CODE) === this.claude;
  }

  /** What a stored choice of model means now; `usual` is the default on Pi. */
  now(ref: ModelRef, usual: ModelRef): ModelRef {
    if (this.has(ref)) return ref;
    if (!this.claude) return this.has(usual) ? usual : ref;
    // The same model, had from Claude Code.
    return MODELS.includes(ref.modelId)
      ? { provider: CLAUDE_CODE, modelId: ref.modelId }
      : this.model;
  }

  /** A setting that names a model as provider/model: nothing where it names one of the other mode. */
  ref(setting: string): string {
    const slash = setting.indexOf("/");
    return slash < 0 || this.has({ provider: setting.slice(0, slash) })
      ? setting
      : "";
  }

  /** Whether a tool has no place in this mode, because Claude Code does its work, or only it has it. */
  lacks(
    tool: string,
    group: { id: string; plugin?: string | undefined },
  ): boolean {
    if (group.id === CLAUDE_CODE) return !this.claude;
    return (
      this.claude &&
      // It has the plugins' servers itself. Those from files in `mcp/` it gets from Workstation.
      (group.plugin !== undefined ||
        GROUPS_OF_PI.has(group.id) ||
        DONE_BY_CLAUDE.has(tool))
    );
  }

  /** From here on, only the models of the mode are there to choose from. Pictures Claude Code cannot make stay. */
  limit(models: MutableModels): void {
    const available = models.getAvailable.bind(models);
    models.getAvailable = async (...args) =>
      (await available(...args)).filter((model) => this.has(model));
    const ofType = models.getAvailableOfType.bind(models);
    models.getAvailableOfType = async (type, ...args) => {
      const list = await ofType(type, ...args);
      return type === "image" ? list : list.filter((model) => this.has(model));
    };
  }
}
