// The conversations that coordinate (Athena's and each project's), started and cleared, and the workers under them.
import type {
  ConversationInfo,
  OpenCoordinator,
  WorkItem,
} from "@workstation/protocol";
import type { Cast } from "../../agent/agents/use.ts";
import { voiceText } from "../../agent/agents/voice.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { Checkout } from "../../computer/worktrees/checkouts.ts";
import { HostPart } from "../host/part.ts";
import { putWork, workKind, workTitle } from "../workers/work.ts";
import { replaced } from "../workspace/edits.ts";
import {
  newId,
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";

export class Coordinators extends HostPart {
  /** A project's coordinator conversation: the one it has, or a new one in its first section. */
  openProjectCoordinator(
    projectId: string,
    input: OpenCoordinator,
  ): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      const project = this.store.project(state, projectId);
      const existing = this.store.find(project.coordinator, state);
      if (existing !== undefined)
        return { state, result: this.host.conversations.info(state, existing) };
      const section = state.sections.find(
        (item) => item.projectId === project.id,
      );
      if (section === undefined)
        throw new WorkspaceError(409, "This project has no section.");
      const agent =
        input.agent === undefined
          ? undefined
          : (await this.env.agents.scan(project.folders[0])).agents.find(
              (item) => item.name === input.agent && item.status === "ok",
            );
      if (input.agent !== undefined && agent === undefined)
        throw new WorkspaceError(404, `No agent is called "${input.agent}".`);
      const now = Date.now();
      const draft: StoredConversation = {
        id: 0,
        sectionId: section.id,
        coordinatorOf: project.id,
        title: agent?.name ?? "Lead",
        titled: true,
        createdAt: now,
        updatedAt: now,
        ...(agent === undefined ? {} : { instructions: voiceText(agent) }),
        ...this.host.models.defaults(state),
        ...this.host.models.projectDefaults(state, section.id),
      };
      const created = await this.host.conversations.createFor(state, draft);
      const stored = { ...draft, id: created.id };
      this.env.log.info(`created coordinator ${created.id} for ${project.id}`);
      const next = {
        ...state,
        projects: replaced(state.projects, project.id, (item) => ({
          ...item,
          coordinator: created.id,
        })),
        conversations: [...state.conversations, stored],
      };
      return {
        state: next,
        result: this.host.conversations.info(next, stored),
      };
    });
  }

  /** Starts a project's coordinator afresh: a new empty one replaces it, and its workers leave the lists. */
  clearProjectCoordinator(projectId: string): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      const project = this.store.project(state, projectId);
      const old = this.store.find(project.coordinator, state);
      if (old === undefined)
        throw new WorkspaceError(404, "This project has no coordinator yet.");
      return this.#startAfresh(state, old, old, (next, id) => ({
        ...next,
        projects: replaced(next.projects, project.id, {
          ...project,
          coordinator: id,
        }),
      }));
    });
  }

  /**
   * Starts the coordinator afresh: a new, empty conversation takes its place and the old one is retired like a
   * deleted conversation. Its viewers are moved to the new one.
   */
  clearCoordinator(): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      const old = this.store.stored(state, this.store.coordinatorId);
      return this.#startAfresh(
        state,
        old,
        {
          title: old.title,
          titled: true,
          // The coordinator keeps its model, thinking level and tool switches through a clear.
          ...this.host.models.defaults(state),
          ...given({
            model: old.model,
            accounts: old.accounts,
            thinkingLevel: old.thinkingLevel,
            tools: old.tools,
          }),
        },
        (next, coordinator) => ({ ...next, coordinator }),
      );
    });
  }

  /** A new, empty conversation takes `old`'s place, keeping what `kept` says; `old` and its workers leave the lists. */
  async #startAfresh(
    state: WorkspaceState,
    old: StoredConversation,
    kept: Omit<StoredConversation, "id" | "createdAt" | "updatedAt">,
    place: (state: WorkspaceState, id: number) => WorkspaceState,
  ) {
    const now = Date.now();
    // What the owner let the old one change was for that conversation.
    const { mayChange: _mayChange, ...rest } = kept;
    const draft = { ...rest, id: 0, createdAt: now, updatedAt: now };
    const { id } = await this.host.conversations.createFor(state, draft);
    const fresh = { ...draft, id };
    // The transcripts stay in the store.
    const gone = new Set([
      old.id,
      ...state.conversations
        .filter((item) => item.workerOf === old.id)
        .map((item) => item.id),
    ]);
    await this.host.conversations.retire([...gone]);
    this.env.log.info(`cleared coordinator ${old.id} → ${id}`);
    const next = place(
      {
        ...state,
        conversations: [
          fresh,
          // Whoever answered to the old one, such as an agent of the team, answers to this one now.
          ...state.conversations
            .filter((item) => !gone.has(item.id))
            .map((item) =>
              item.delegatedBy === old.id ? { ...item, delegatedBy: id } : item,
            ),
        ],
      },
      id,
    );
    return { state: next, result: this.host.conversations.info(next, fresh) };
  }

  /** Marks a listed conversation as waiting on its delegator's answer, or clears the mark. Others are ignored. */
  setAsking(id: number, asking: boolean): Promise<void> {
    return this.store.update(async (state) => {
      const stored = this.store.find(id, state);
      if (stored === undefined || (stored.asking === true) === asking)
        return state;
      const { asking: _asking, ...rest } = stored;
      const next: StoredConversation = asking ? { ...rest, asking } : rest;
      return {
        ...state,
        conversations: replaced(state.conversations, id, next),
      };
    });
  }

  /** Whether a conversation hands its work to threads and stays free to talk: Athena, and a project's Lead. */
  handsOut(id: number): boolean {
    return (
      id === this.store.coordinatorId ||
      this.store.find(id)?.coordinatorOf !== undefined
    );
  }

  /** Files a coordinator's child as a worker conversation under it. Idempotent; other parents are ignored. */
  registerWorker(
    parentId: number,
    childId: number,
    task: string,
    checkout?: Checkout,
    { model, thinkingLevel, maxTurns, only, never }: Cast = {},
  ): Promise<void> {
    return this.store.update(async (state) => {
      const parent = this.store.find(parentId, state);
      // A child becomes a worker conversation in the lists when its parent coordinates: Athena, or a profile with workers.
      const isCoordinator =
        parent !== undefined &&
        (parent.id === this.store.coordinatorId ||
          profileOf(state, parent)?.workers !== undefined);
      if (
        !isCoordinator ||
        state.conversations.some((item) => item.id === childId)
      )
        return state;
      const now = Date.now();
      const line = task.trim().split("\n")[0] ?? "";
      const worker: StoredConversation = {
        id: childId,
        ...given({ sectionId: parent.sectionId }),
        workerOf: parent.id,
        ...(checkout === undefined ? {} : { checkout }),
        title: line.length > 60 ? `${line.slice(0, 59)}…` : line || "Worker",
        titled: true,
        createdAt: now,
        updatedAt: now,
        ...this.host.models.defaults(state),
        ...given({
          model: model ?? this.host.models.answering(state, parent),
          thinkingLevel: thinkingLevel ?? parent.thinkingLevel,
          accounts: parent.accounts,
          maxTurns,
          file:
            only === undefined && never === undefined
              ? undefined
              : given({ tools: only, disallowedTools: never }),
        }),
      };
      const kind = workKind(task);
      this.env.log.info(`worker ${childId} under ${parent.id}`);
      const projectId =
        parent.coordinatorOf ?? projectOf(state, parent).project?.id;
      const row: WorkItem = {
        id: newId().slice(0, 8),
        title: workTitle(task),
        owner: "worker",
        ...(projectId === undefined ? {} : { projectId }),
        conversationId: childId,
        requestedBy: parent.id,
        state: "running",
        kind,
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...state,
        conversations: [...state.conversations, worker],
        work: putWork(state.work ?? [], row),
      };
    });
  }
}
