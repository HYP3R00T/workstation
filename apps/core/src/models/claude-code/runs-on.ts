// Which program answers with a model: the installed Claude Code with its own, or Pi with a provider's. The model of a
// conversation decides it, for that conversation alone.
import type { ModelRef, RunsOn } from "@workstation/protocol";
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

/**
 * Tools of Workstation's whose work Claude Code does itself: it finds and loads tools, runs no commands on the side, and
 * sums up a long conversation.
 */
const DONE_BY_CLAUDE = new Set(["abilities", "commands", "start_afresh"]);
const GROUPS_OF_PI = new Set(["codemode"]);

type Group = { id: string; plugin?: string | undefined };

/** The only program a tool is offered in; undefined for one that is in both. */
export const onlyOn = (tool: string, group: Group): RunsOn | undefined =>
  group.id === CLAUDE_CODE
    ? CLAUDE_CODE
    : GROUPS_OF_PI.has(group.id) || DONE_BY_CLAUDE.has(tool)
      ? "pi"
      : undefined;

/** Whether an agent goes without a tool because of the program it runs on. Without `claude`, no program is meant. */
export function lacks(
  tool: string,
  group: Group,
  claude: boolean | undefined,
): boolean {
  if (claude === undefined) return false;
  // Claude Code has the plugins' servers itself. Those from files in `mcp/` it gets from Workstation.
  if (claude && group.plugin !== undefined) return true;
  const only = onlyOn(tool, group);
  return only !== undefined && (only === CLAUDE_CODE) !== claude;
}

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
