// The workspace record in memory and in Durable, and the one queue its changes go through: each change reads what the
// last one wrote, is stored, and then reaches every client.
import type {
  Project,
  Provenance,
  Section,
  Workspace,
} from "@workstation/protocol";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { Services } from "../../models/claude-code/connections/services.ts";
import {
  projectOf,
  type StoredConversation,
  store,
  titleOf,
  WorkspaceDoc,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import { workstationRoot } from "../workspace/workstation-folder.ts";
import { context, HostPart } from "./part.ts";

import type { HostParts } from "./parts.ts";

/** A helper that is no conversation of the workspace's own. */
type Helper = {
  /** The conversation that started it. */
  of: number;
  folder?: string;
  services: Services;
};

type WorkspaceClient = (workspace: Workspace) => void;

export class WorkspaceStore extends HostPart {
  state: WorkspaceState;
  readonly workspaceClients = new Set<WorkspaceClient>();
  queue: Promise<unknown> = Promise.resolve();
  /** Run once the change being made is stored and published, such as disconnecting a deleted conversation's viewers. */
  afterPublish: (() => void)[] = [];

  /** Helpers without a record in the workspace, once they ran something: whom each works for, and where. */
  readonly helpers = new Map<number, Helper>();

  constructor(host: HostParts, state: WorkspaceState) {
    super(host);
    this.state = state;
  }

  /** Athena's conversation. */
  get coordinatorId(): number {
    return this.state.coordinator ?? 0;
  }

  /** Sends the workspace now and after every change, until the returned function is called. */
  subscribeWorkspace(send: WorkspaceClient): () => void {
    this.workspaceClients.add(send);
    send(this.host.workspace());
    return () => this.workspaceClients.delete(send);
  }

  publish(): void {
    const workspace = this.host.workspace();
    for (const client of this.workspaceClients) client(workspace);
  }

  /** Runs one workspace change after the last, stores it, then tells every client. */
  change<T>(
    change: (
      state: WorkspaceState,
    ) => Promise<{ state: WorkspaceState; result: T }>,
  ): Promise<T> {
    const run = this.queue.then(async () => {
      this.afterPublish = [];
      const { state, result } = await change(this.state);
      if (state !== this.state) {
        await this.env.harness.commit(async (tx) => {
          store(await tx.doc(WorkspaceDoc), state);
        }, context);
        this.state = state;
        this.publish();
      }
      // Viewers learn the new workspace first, then a deleted conversation's streams end.
      for (const task of this.afterPublish.splice(0)) task();
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** A change with nothing to return: the next state, or the same one for no change. */
  update(
    next: (state: WorkspaceState) => WorkspaceState | Promise<WorkspaceState>,
  ): Promise<void> {
    return this.change(async (state) => ({
      state: await next(state),
      result: undefined,
    }));
  }

  project(state: WorkspaceState, id: string): Project {
    const project = state.projects.find((item) => item.id === id);
    if (project === undefined)
      throw new WorkspaceError(404, "No such project.");
    return project;
  }

  section(state: WorkspaceState, id: string): Section {
    const section = state.sections.find((item) => item.id === id);
    if (section === undefined)
      throw new WorkspaceError(404, "No such section.");
    return section;
  }

  find(
    id: number | undefined,
    state = this.state,
  ): StoredConversation | undefined {
    return state.conversations.find((item) => item.id === id);
  }

  stored(state: WorkspaceState, id: number): StoredConversation {
    const conversation = this.find(id, state);
    if (conversation === undefined)
      throw new WorkspaceError(404, "No such conversation.");
    return conversation;
  }

  /** The Workstation folder, absolute. */
  root(): string {
    return workstationRoot(this.env.workstationFolder?.());
  }

  titleOf(id: number): string {
    const found = this.find(id);
    return found === undefined ? `conversation ${id}` : titleOf(found);
  }

  /**
   * Who an agent speaking from conversation `id` is, for the messages it sends: the global coordinator by its name, a
   * project's coordinator, or a conversation by its title.
   */
  senderOf(id: number): Provenance["source"] {
    const found = this.find(id);
    const name =
      id === this.coordinatorId
        ? this.state.profile.name
        : found && titleOf(found);
    return {
      kind: "agent",
      conversationId: id,
      ...(name === undefined || name === "" ? {} : { name }),
    };
  }

  /** A conversation's record, or for a helper that has none, that of the one it works for. */
  recordFor(id: number): StoredConversation | undefined {
    const of = this.helpers.get(id)?.of;
    return this.find(id) ?? (of === undefined ? undefined : this.recordFor(of));
  }

  /** The project a conversation belongs to, for its secrets. */
  projectIdOf(id: number): string | undefined {
    const stored = this.recordFor(id);
    return stored?.coordinatorOf ?? projectOf(this.state, stored).project?.id;
  }

  /** The conversation to stream: the coordinator when none is named, else the one named if it exists. */
  resolve(id: number | undefined): number | undefined {
    if (id === undefined) return this.coordinatorId;
    return this.state.conversations.some((item) => item.id === id)
      ? id
      : undefined;
  }
}
