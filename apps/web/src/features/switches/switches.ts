// Tools, skills and agents are switched the same way at three levels: the machine, a project and one conversation, the
// most specific winning (Core's shared/switches.ts). This is the one place that knows where a change goes.
import { call } from "@/lib/api.ts";

export type SwitchKind = "tools" | "skills" | "agents";

export type SwitchLevel =
  | { at: "machine" }
  | { at: "project"; id: string }
  | { at: "conversation"; id: number };

/** New values by name; null removes this level's own, so the level above decides again. */
export type SwitchChange = Record<string, boolean | null>;

export function switchesPath(level: SwitchLevel, kind: SwitchKind): string {
  if (level.at === "project") return `/api/projects/${level.id}/${kind}`;
  if (level.at === "conversation")
    return `/api/conversations/${level.id}/${kind}`;
  return kind === "agents" ? "/api/agent-defs/switches" : `/api/${kind}`;
}

/** Saves a change; resolves to the problem to show, or undefined. */
export const setSwitches = (
  level: SwitchLevel,
  kind: SwitchKind,
  change: SwitchChange,
): Promise<string | undefined> =>
  call("PUT", switchesPath(level, kind), { [kind]: change });
