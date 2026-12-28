// Which model a name written by hand means.

/**
 * The model a `model` line names among the models the owner can use: a full `provider/id`, a bare id, or a word such
 * as `sonnet` that is part of one id (the newest such id wins). `inherit` and nothing name no model. A file written on
 * one program names the same model on the other, where another provider has it.
 */
export function matchModel<T extends { provider: string; id: string }>(
  wanted: string | undefined,
  available: readonly T[],
): T | undefined {
  const value = wanted?.trim();
  if (value === undefined || value === "" || value === "inherit")
    return undefined;
  const exact =
    available.find((model) => `${model.provider}/${model.id}` === value) ??
    available.find((model) => model.id === value);
  if (exact !== undefined) return exact;
  const bare = value.split("/").at(-1) ?? value;
  const elsewhere = available.find((model) => model.id === bare);
  if (elsewhere !== undefined) return elsewhere;
  const word = value.toLowerCase();
  return available
    .filter((model) => model.id.toLowerCase().includes(word))
    .sort((a, b) => b.id.localeCompare(a.id))[0];
}
