// What the fence (../../fence/reach.ts) lets agents change here: Workstation's working folders, the projects' folders
// with their worktrees, and what the owner said yes to in one conversation, worked out from the workspace at every use.
import { join } from "node:path";
import type { ConversationId } from "../../engine/durable.ts";
import { realSync } from "../../fence/guard.ts";
import { holdReach, whyNever } from "../../fence/reach.ts";
import { gitFolderOf } from "../../fence/sandbox.ts";
import { replaced } from "../edits.ts";
import { context, HostPart } from "./part.ts";

/** Of the machine folder, what studios' code and the sandboxes of projects are kept in. */
const MACHINE = ["studios", "studio-saves", "sandbox"];

export class Places extends HostPart {
  #release = () => {};
  /** The conversation a helper without a record of its own works for. */
  readonly #worksFor = new Map<number, number>();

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
      given: (id) => this.store.find(this.#asker(id))?.mayChange ?? [],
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
    const next = this.store.find(id)?.workerOf ?? this.#worksFor.get(id);
    return next === undefined || next === id ? id : this.#asker(next);
  }

  /** Finds out whom a helper works for, before it runs something. */
  async know(id: number): Promise<void> {
    if (this.store.find(id) !== undefined || this.#worksFor.has(id)) return;
    const record = await this.env.harness.commit(
      (tx) => tx.conversation(id as ConversationId),
      context,
    );
    const owner = record?.owner?.conversationId;
    if (owner === undefined) return;
    this.#worksFor.set(id, Number(owner));
    await this.know(Number(owner));
  }

  /** The owner said yes to one file or folder, for as long as the conversation is there. */
  allow(asking: number, path: string): Promise<void> {
    const id = this.#asker(asking);
    return this.store.update((state) => {
      const stored = this.store.stored(state, id);
      const mayChange = [...new Set([...(stored.mayChange ?? []), path])];
      return {
        ...state,
        conversations: replaced(state.conversations, id, {
          ...stored,
          mayChange,
        }),
      };
    });
  }
}
