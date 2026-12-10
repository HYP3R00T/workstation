// Edits to the user's key rules, as the Keyboard tab makes them. The user's list is ordered like VS Code's
// keybindings.json: a rule adds a binding, a rule whose command starts with "-" removes earlier ones.
import type { ActiveRule, KeyRule } from "./bindings.ts";

/** Give a command a new key. An existing binding, if given, is replaced; a default one is removed with a "-" rule. */
export function rebind(
  rules: readonly KeyRule[],
  command: string,
  replacing: ActiveRule | undefined,
  key: string,
): KeyRule[] {
  const when = replacing?.when;
  const next =
    replacing === undefined ? [...rules] : removeBinding(rules, replacing);
  next.push(when === undefined ? { key, command } : { key, command, when });
  return next;
}

/** Remove one binding: drop it if it is the user's own, or add a "-" rule if it comes from a default or studio. */
export function removeBinding(
  rules: readonly KeyRule[],
  binding: ActiveRule,
): KeyRule[] {
  if (binding.layer === "user") {
    return rules.filter(
      (rule) =>
        !(
          rule.command === binding.command &&
          rule.key === binding.key &&
          rule.when === binding.when
        ),
    );
  }
  const removal: KeyRule = { key: binding.key, command: `-${binding.command}` };
  if (binding.when !== undefined) removal.when = binding.when;
  return [...rules, removal];
}

/** Drop every user rule about a command, so only its defaults apply again. */
export function resetCommand(
  rules: readonly KeyRule[],
  command: string,
): KeyRule[] {
  return rules.filter(
    (rule) => rule.command !== command && rule.command !== `-${command}`,
  );
}

/** Whether the user changed a command's keys. */
export function isCustomized(
  rules: readonly KeyRule[],
  command: string,
): boolean {
  return rules.some(
    (rule) => rule.command === command || rule.command === `-${command}`,
  );
}
