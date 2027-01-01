// A group of tools as Core keeps it: what the owner sees and switches, with the code the engine runs.
import type { ToolGroup } from "@workstation/protocol";
import type { Extension, ToolRegistration } from "./durable.ts";

/**
 * For a tool that changes something: it waits for the calls before it and holds up those after it. An answer that asks
 * for one among others has all of them run one after another, as the model wrote them; one that only reads and looks
 * has them side by side.
 */
export const IN_ORDER = { executionMode: "sequential" } as const;

/** A group with its code. Later an "agent" group wraps another agent installed on the machine; see the design note. */
export type ToolGroupEntry = ToolGroup & {
  /** Never named in the list of switched-off tools: the owner does not switch it on from a conversation. */
  unlisted?: boolean;
  /** Why its tools cannot run now (no account has the model they need), or undefined when they can; read at each use. */
  blockedBy?: () => string | undefined;
  /** Its tools that change files: the one their `path` names, or any in the folder they run in. For undo. */
  changes?: Readonly<Record<string, "path" | "folder">>;
  extension: Extension;
  registrations: readonly ToolRegistration[];
};
