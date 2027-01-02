// Which model a name written by hand means.
import { programOf } from "../programs/programs.ts";

/**
 * The model a `model` line names among the models the owner can use: a full `provider/id`, a bare id, or a word such
 * as `sonnet` that is part of one id (the newest such id wins). `inherit` and nothing name no model. A model whose
 * provider is not there is had from another that has it. Where the name leaves open which program runs it, Claude Code
 * or pi, it is the one of `beside`, the model in use where the name is used.
 */
export function matchModel<T extends { provider: string; id: string }>(
  wanted: string | undefined,
  available: readonly T[],
  beside?: { provider: string },
): T | undefined {
  const value = wanted?.trim();
  if (value === undefined || value === "" || value === "inherit")
    return undefined;
  const exact = available.find(
    (model) => `${model.provider}/${model.id}` === value,
  );
  if (exact !== undefined || beside === undefined)
    return exact ?? byName(value, available);
  return (
    byName(
      value,
      available.filter((model) => programOf(model) === programOf(beside)),
    ) ?? byName(value, available)
  );
}

function byName<T extends { provider: string; id: string }>(
  value: string,
  available: readonly T[],
): T | undefined {
  const exact = available.find((model) => model.id === value);
  if (exact !== undefined) return exact;
  const bare = value.split("/").at(-1) ?? value;
  const elsewhere = available.find((model) => model.id === bare);
  if (elsewhere !== undefined) return elsewhere;
  const word = value.toLowerCase();
  return available
    .filter((model) => model.id.toLowerCase().includes(word))
    .sort((a, b) => b.id.localeCompare(a.id))[0];
}
