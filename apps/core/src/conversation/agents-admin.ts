// The agent folders Core looks in and the order work is handed to other agents. Split out of the host, which keeps the
// conversations; this part needs the agent scanner, the workspace's state and a way to change it.
import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import type {
  DelegationState,
  SetAgentRoots,
  SetDelegationOrder,
} from "@workstation/protocol";
import type { AgentService } from "../agents/service.ts";
import {
  adapterFor,
  clearExhausted,
  DEFAULT_ORDER,
  exhaustedInfo,
  findProgram,
} from "../builtins/kernel.ts";
import type { WorkspaceAccess } from "./skills-admin.ts";
import { WorkspaceError } from "./workspace.ts";

export class AgentsAdmin {
  readonly #agents: AgentService;
  readonly #access: WorkspaceAccess;

  constructor(agents: AgentService, access: WorkspaceAccess) {
    this.#agents = agents;
    this.#access = access;
  }

  /** The delegation order and what Core knows of each backend now. */
  delegationState(): DelegationState {
    const order = this.#access.state().delegationOrder ?? DEFAULT_ORDER;
    return {
      order,
      backends: DEFAULT_ORDER.map(({ backend }) => {
        const adapter = adapterFor(backend);
        const out = exhaustedInfo(backend);
        return {
          backend,
          label:
            backend === "workstation"
              ? "Built-in sub-agent"
              : (adapter?.label ?? backend),
          found:
            backend === "workstation" ||
            (adapter !== undefined &&
              findProgram(adapter.binaries) !== undefined),
          ...(out === undefined
            ? {}
            : { exhaustedUntil: out.until, reason: out.reason }),
        };
      }),
    };
  }

  async setDelegationOrder(
    input: SetDelegationOrder,
  ): Promise<DelegationState> {
    const names = input.order.map((item) => item.backend);
    if (
      names.length !== DEFAULT_ORDER.length ||
      new Set(names).size !== names.length
    )
      throw new WorkspaceError(400, "List every backend exactly once.");
    await this.#access.change(async (state) => ({
      state: { ...state, delegationOrder: input.order },
      result: undefined,
    }));
    clearExhausted();
    return this.delegationState();
  }

  /**
   * Switches agent folders on or off, adds a read-only folder by path, or forgets an added one, as for skills. Only
   * folders Core lists are switched; an added folder must exist.
   */
  async setRoots(change: SetAgentRoots): Promise<void> {
    const listed = (await this.#agents.scan(undefined)).roots;
    const known = (path: string) => listed.find((root) => root.path === path);
    for (const path of Object.keys(change.roots ?? {}))
      if (known(path) === undefined)
        throw new WorkspaceError(
          404,
          `${path} is not an agent folder Core lists.`,
        );
    let added: string | undefined;
    if (change.add !== undefined) {
      if (!isAbsolute(change.add) && !change.add.startsWith("~"))
        throw new WorkspaceError(400, "Give the folder's full path.");
      added = resolve(change.add.replace(/^~(?=$|\/)/, this.#agents.userHome));
      const info = await stat(added).catch(() => undefined);
      if (info?.isDirectory() !== true)
        throw new WorkspaceError(400, `${added} is not a folder.`);
      if (known(added) !== undefined)
        throw new WorkspaceError(409, `${added} is already an agent folder.`);
    }
    if (
      change.remove !== undefined &&
      !(this.#access.state().customAgentRoots ?? []).includes(change.remove) &&
      known(change.remove) === undefined
    )
      throw new WorkspaceError(404, `${change.remove} is not in the list.`);
    await this.#access.change(async (current) => {
      const hidden = new Set(current.hiddenAgentRoots ?? []);
      const custom = new Set(current.customAgentRoots ?? []);
      const removed = new Set(current.removedAgentRoots ?? []);
      if (change.restore === true) removed.clear();
      for (const [path, on] of Object.entries(change.roots ?? {}))
        if (on) hidden.delete(path);
        else hidden.add(path);
      if (added !== undefined) {
        custom.add(added);
        removed.delete(added);
      }
      if (change.remove !== undefined) {
        if (custom.has(change.remove)) custom.delete(change.remove);
        else removed.add(change.remove);
        hidden.delete(change.remove);
      }
      return {
        state: {
          ...current,
          hiddenAgentRoots: hidden.size === 0 ? undefined : [...hidden].sort(),
          customAgentRoots: custom.size === 0 ? undefined : [...custom],
          removedAgentRoots:
            removed.size === 0 ? undefined : [...removed].sort(),
        },
        result: undefined,
      };
    });
    this.#agents.refresh();
  }
}
