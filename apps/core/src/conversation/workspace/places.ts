// What the fence (safety/fence/reach.ts) lets agents change here: Workstation's working folders, the projects' folders
// with their worktrees, and what the owner said yes to in one conversation, worked out from the workspace at every use.
import { join } from "node:path";
import { HelperServices } from "../../agent/agents/use.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { AgentDoc, type ConversationId } from "../../models/engine/durable.ts";
import { realSync } from "../../safety/fence/guard.ts";
import { holdReach, whyNever } from "../../safety/fence/reach.ts";
import { gitFolderOf } from "../../safety/fence/sandbox.ts";
import { context, HostPart } from "../host/part.ts";
import { replaced } from "./edits.ts";
import type { StoredConversation } from "./workspace.ts";

/** Of the machine folder, what studios' code and the sandboxes of projects are kept in. */
const MACHINE = ["studios", "studio-saves", "sandbox"];

/** How long a yes lasts: a conversation such as Athena's has no end of its own. */
const DAY = 24 * 60 * 60 * 1000;

export class Places extends HostPart {
  #release = () => {};

  start(machineHome: string | undefined): void {
    const machine =
      machineHome === undefined
        ? []
        : MACHINE.map((name) => realSync(join(machineHome, name)));
    this.#release = holdReach(() => ({
      home: this.env.wholeHome(),
      folders: [
        ...machine,
        ...(this.env.workstationFolder === undefined
          ? []
          : [realSync(this.store.root())]),
        ...this.#projects(),
      ],
      given: (id) => this.given(id).map(({ path }) => path),
    }));
  }

  stop(): void {
    this.#release();
  }

  #projects(): string[] {
    const { projects, conversations } = this.store.state;
    const folders = projects
      .flatMap((project) => project.folders)
      .filter((folder) => whyNever(folder) === undefined);
    return [
      ...folders,
      // A project may itself be a worktree of a repository elsewhere, which git then writes to.
      ...folders
        .flatMap((folder) => gitFolderOf(folder)?.git ?? [])
        .filter((git) => whyNever(git) === undefined),
      // The dev worktree, and workers' own.
      ...conversations.flatMap((item) => item.checkout?.path ?? []),
    ];
  }

  /** The conversation whose yeses count for this one: a helper's are those of the agent it works for. */
  #asker(id: number): number {
    const next =
      this.store.find(id)?.workerOf ?? this.store.helpers.get(id)?.of;
    return next === undefined || next === id ? id : this.#asker(next);
  }

  /** Finds out whom a helper works for, and what it may, before it runs something. */
  async know(id: number): Promise<void> {
    if (this.store.find(id) !== undefined || this.store.helpers.has(id)) return;
    const helper = await this.env.harness.commit(async (tx) => {
      const own = id as ConversationId;
      const owner = (await tx.conversation(own))?.owner?.conversationId;
      if (owner === undefined) return undefined;
      const { cwd } = await tx.doc(AgentDoc, own);
      const { only, never } = await tx.doc(HelperServices, own);
      return {
        of: Number(owner),
        ...given({ folder: cwd }),
        services: {
          never: [...never],
          ...(only === null ? {} : { only: [...only] }),
        },
      };
    }, context);
    if (helper === undefined) return;
    this.store.helpers.set(id, helper);
    await this.know(helper.of);
  }

  /** What the owner said yes to in a conversation, as far as it still counts. */
  given(id: number): NonNullable<StoredConversation["mayChange"]> {
    const all = this.store.find(this.#asker(id))?.mayChange ?? [];
    return all.filter(({ until }) => until > Date.now());
  }

  /** The owner said yes to one file or folder, for a day. */
  allow(id: number, path: string): Promise<void> {
    return this.#set(id, path, [{ path, until: Date.now() + DAY }]);
  }

  /** The owner takes a yes back. A command that is running keeps what it was started with. */
  async takeBack(id: number, path: string): Promise<void> {
    if (!this.given(id).some((item) => item.path === path))
      throw new WorkspaceError(404, `It may not change ${path}.`);
    await this.#set(id, path, []);
  }

  /** Puts `now` in the place of what was said about this path, and drops what has ended. */
  #set(
    asking: number,
    path: string,
    now: NonNullable<StoredConversation["mayChange"]>,
  ): Promise<void> {
    const id = this.#asker(asking);
    return this.store.update((state) => ({
      ...state,
      conversations: replaced(state.conversations, id, {
        ...this.store.stored(state, id),
        mayChange: [
          ...this.given(id).filter((item) => item.path !== path),
          ...now,
        ],
      }),
    }));
  }
}
