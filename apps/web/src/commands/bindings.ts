// Which command a key runs. Rules come in three layers, as in VS Code: Workstation's defaults, then studios', then
// the user's own ordered list. A user rule whose command starts with "-" removes earlier rules for that command
// (for that key, and that `when` if it gives one). Among the rules for a key whose `when` holds now, the user's beat
// a studio's, which beat the defaults; within a layer the more specific `when` wins, then the later rule.
import { normalizeChord, type Platform } from "./keys.ts";
import { type Context, canOverlap, holds, specificity } from "./when.ts";

export type Layer = "default" | "studio" | "user";

/** One key rule, the shape of the user's key bindings file. */
export type KeyRule = {
  key: string;
  /** A command ID, or "-" and an ID to remove that command's earlier rules. */
  command: string;
  when?: string;
};

export type ActiveRule = KeyRule & {
  layer: Layer;
  /** Position across all layers, for "the later rule wins". */
  order: number;
};

const RANK: Record<Layer, number> = { default: 0, studio: 1, user: 2 };

/** The rules in effect after removals, with keys written the canonical way. Rules with bad keys are dropped. */
export function effectiveRules(
  layers: { layer: Layer; rules: readonly KeyRule[] }[],
  platform: Platform,
): ActiveRule[] {
  let active: ActiveRule[] = [];
  let order = 0;
  for (const { layer, rules } of layers) {
    for (const rule of rules) {
      let key: string;
      try {
        key = normalizeChord(rule.key, platform);
      } catch {
        continue;
      }
      if (rule.command.startsWith("-")) {
        const command = rule.command.slice(1);
        active = active.filter(
          (other) =>
            !(
              other.command === command &&
              other.key === key &&
              (rule.when === undefined || other.when === rule.when)
            ),
        );
        continue;
      }
      active.push({ ...rule, key, layer, order: order++ });
    }
  }
  return active;
}

/** The rule a chord runs now, or undefined. Rules whose `when` cannot be parsed never match. */
export function resolveKey(
  chord: string,
  rules: readonly ActiveRule[],
  context: Context,
): ActiveRule | undefined {
  let best: ActiveRule | undefined;
  let bestScore: [number, number, number] = [-1, -1, -1];
  for (const rule of rules) {
    if (rule.key !== chord) continue;
    let applies = false;
    try {
      applies = holds(rule.when, context);
    } catch {
      applies = false;
    }
    if (!applies) continue;
    const score: [number, number, number] = [
      RANK[rule.layer],
      specificity(rule.when),
      rule.order,
    ];
    if (
      score[0] > bestScore[0] ||
      (score[0] === bestScore[0] &&
        (score[1] > bestScore[1] ||
          (score[1] === bestScore[1] && score[2] > bestScore[2])))
    ) {
      best = rule;
      bestScore = score;
    }
  }
  return best;
}

/** The other commands bound to the same key that could apply at the same time as `rule`. */
export function conflictsOf(
  rule: { key: string; command: string; when?: string },
  rules: readonly ActiveRule[],
): ActiveRule[] {
  return rules.filter((other) => {
    if (other.key !== rule.key || other.command === rule.command) return false;
    try {
      return canOverlap(rule.when, other.when);
    } catch {
      return false;
    }
  });
}
