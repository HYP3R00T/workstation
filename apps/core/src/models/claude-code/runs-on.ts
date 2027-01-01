// Which models are Claude Code's, for what starts, asks and sets up Claude Code. What else differs by the program is in
// as-program.ts.
import type { ModelRef } from "@workstation/protocol";
import type { MutableModels } from "../engine/ai.ts";
import { CLAUDE_CODE, MODELS } from "./models.ts";

/** Whether Claude Code answers with this model. */
export const onClaude = (
  model: Pick<ModelRef, "provider"> | undefined,
): boolean => model?.provider === CLAUDE_CODE;

/** The same of a setting that names a model as provider/model. */
export const namesClaude = (setting: string): boolean =>
  setting.startsWith(`${CLAUDE_CODE}/`);

/** Claude Code's models, as provider/model. */
export const CLAUDE_MODELS: readonly string[] = MODELS.map(
  (id) => `${CLAUDE_CODE}/${id}`,
);

/** From here on, Claude Code's models are only there to choose from where it is installed. */
export function whereInstalled(
  models: MutableModels,
  installed: () => Promise<boolean>,
): void {
  const reached = async <T extends { provider: string }>(
    list: readonly T[],
  ): Promise<T[]> => {
    const there = !list.some(onClaude) || (await installed());
    return list.filter((model) => there || !onClaude(model));
  };
  const available = models.getAvailable.bind(models);
  models.getAvailable = async (...args) => reached(await available(...args));
  const ofType = models.getAvailableOfType.bind(models);
  models.getAvailableOfType = async (type, ...args) =>
    reached(await ofType(type, ...args));
}
