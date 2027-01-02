// A group of tools as Core keeps it: what the owner sees and switches, with the code the engine runs.
import type { ToolGroup } from "@workstation/protocol";
import type { Extension, ToolRegistration } from "./durable.ts";

/** A group with its code. Later an "agent" group wraps another agent installed on the machine; see the design note. */
export type ToolGroupEntry = ToolGroup & {
  /** Never named in the list of switched-off tools: the owner does not switch it on from a conversation. */
  unlisted?: boolean;
  /** Why its tools cannot run now (no account has the model they need), or undefined when they can; read at each use. */
  blockedBy?: () => string | undefined;
  /** Its tools that change files: the one their `path` names, or any in the folder they run in. For undo. */
  changes?: Readonly<Record<string, "path" | "folder">>;
  /**
   * Its tools that may change what another step of the same answer reads or changes, and so take their turn
   * (conversation/runs/in-order.ts). Not one that only brings a new file, such as a picture: several are made at once.
   */
  inOrder?: readonly string[];
  /** Makes its tools simpler for a conversation that leads no others; Athena and a project's Lead go without it. */
  plain?: Extension;
  extension: Extension;
  registrations: readonly ToolRegistration[];
};
