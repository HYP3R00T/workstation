// The three levels of switches (defaults, project, conversation) that tools, skills, agents and hooks share.
import type { Project } from "@workstation/protocol";
import { applySwitches } from "../../agent/tools/catalog.ts";
import {
  currentSwitches,
  replacedBy,
} from "../../base/shared/renamed-tools.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { HostPart } from "../host/part.ts";
import { replaced } from "./edits.ts";
import {
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "./workspace.ts";

/** What can be switched on or off at the three levels. */
export type SwitchKind = "tools" | "skills" | "agents" | "hooks";

/** A change with what it does away with: a tool's switch takes the place of those of the tools it was made from. */
const whole = (
  kind: SwitchKind,
  change: Readonly<Record<string, boolean | null>>,
) => (kind === "tools" ? { ...replacedBy(change), ...change } : change);

export class Switches extends HostPart {
  /** Sets one level's switches; `null` removes a switch so the level below decides again. */
  setDefaultSwitches(
    kind: SwitchKind,
    change: Readonly<Record<string, boolean | null>>,
  ): Promise<void> {
    return this.store.update(async (state) => ({
      ...state,
      [kind]: applySwitches(state[kind], whole(kind, change)),
    }));
  }

  setProjectSwitches(
    id: string,
    kind: SwitchKind,
    change: Readonly<Record<string, boolean | null>>,
  ): Promise<Project> {
    return this.store.change(async (state) => {
      const { [kind]: current, ...rest } = this.store.project(state, id);
      const switches = applySwitches(current, whole(kind, change));
      const project: Project =
        switches === undefined ? rest : { ...rest, [kind]: switches };
      return {
        state: {
          ...state,
          projects: replaced(state.projects, id, project),
        },
        result: project,
      };
    });
  }

  setConversationSwitches(
    id: number,
    kind: SwitchKind,
    change: Readonly<Record<string, boolean | null>>,
  ): Promise<void> {
    return this.store.update(async (state) => {
      const { [kind]: current, ...rest } = this.store.stored(state, id);
      const switches = applySwitches(current, whole(kind, change));
      const conversation: StoredConversation =
        switches === undefined ? rest : { ...rest, [kind]: switches };
      return {
        ...state,
        conversations: replaced(state.conversations, id, conversation),
      };
    });
  }

  levels(
    kind: SwitchKind,
    state: WorkspaceState,
    conversation: StoredConversation | undefined,
  ) {
    const now = (switches: Readonly<Record<string, boolean>> | undefined) =>
      switches !== undefined && kind === "tools"
        ? currentSwitches(switches)
        : switches;
    return {
      defaults: now(state[kind]),
      project: now(projectOf(state, conversation).project?.[kind]),
      conversation: now(conversation?.[kind]),
    };
  }

  checkNames(what: string, switches: Readonly<Record<string, unknown>>): void {
    for (const name of Object.keys(switches))
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(name))
        throw new WorkspaceError(400, `"${name}" is not ${what} name.`);
  }
}
