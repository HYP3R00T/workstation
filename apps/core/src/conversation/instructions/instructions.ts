// What a conversation is told: its instruction layers with the briefing and the names of the owner's secrets.
import type {
  Personalization,
  UpdatePersonalization,
} from "@workstation/protocol";
import { PROFILES } from "../../agent/profiles/profiles.ts";
import { type BriefingWork, briefing } from "../coordinators/briefing.ts";
import { clashNote } from "../coordinators/coordinator-files.ts";
import { HostPart } from "../host/part.ts";
import { outcomeRollup, rollupLine } from "../workers/work.ts";
import {
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import { instructionLayers, instructionsFor } from "./instruction-layers.ts";

export class Instructions extends HostPart {
  /** Claude Code's helpers work in the project's own folder, so its Lead hears nothing there of dev worktrees. */
  #onProgram(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): WorkspaceState {
    if (!this.host.models.onClaude(state, conversation)) return state;
    return {
      ...state,
      projects: state.projects.map(
        ({ isolation: _isolation, parallel: _parallel, ...project }) => project,
      ),
    };
  }

  /** A conversation's instructions, level by level. */
  layersOf(state: WorkspaceState, conversation: StoredConversation) {
    return instructionLayers(
      this.#onProgram(state, conversation),
      conversation,
      this.host.folders.folderNote(state, conversation),
      undefined,
      this.briefing(state, conversation),
    );
  }

  /** A conversation's instructions, with what there is to know of its bash. */
  instructionsOf(
    state: WorkspaceState,
    conversation: StoredConversation,
    role?: string,
  ) {
    const text = instructionsFor(
      this.#onProgram(state, conversation),
      conversation,
      this.host.folders.folderNote(state, conversation),
      role,
      role === undefined ? this.briefing(state, conversation) : undefined,
    );
    return [
      text,
      ...this.bashNotes(projectOf(state, conversation).project?.id),
    ].join("\n\n");
  }

  /** Last in the instructions: that rtk shortens what commands print, and the secrets bash has. */
  bashNotes(projectId: string | undefined): string[] {
    return [this.env.shortenNote(), this.secretsNote(projectId)].filter(
      (note) => note !== undefined,
    );
  }

  /** The line on the secrets a conversation's bash has; undefined when there are none. */
  secretsNote(projectId: string | undefined): string | undefined {
    const names = this.env.secrets?.names(projectId) ?? [];
    if (names.length === 0) return undefined;
    return `Secrets the owner saved, set in bash's environment by name: ${names.map((name) => `$${name}`).join(", ")}. Use them by name in commands (such as \`curl -H "Authorization: Bearer $${names[0]}"\`); never print, echo or write their values. Tool results show any value that slips out as [secret NAME].`;
  }

  /** The work ledger's rows, for the briefing. */
  #workItems(): BriefingWork[] {
    return this.host.work.workShown(this.store.state).work ?? [];
  }

  /** Core's briefing for Athena and a project's coordinator; undefined for any other conversation. */
  briefing(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): string | undefined {
    const profile = profileOf(state, conversation);
    if (profile !== PROFILES.athena && profile !== PROFILES.coordinator)
      return undefined;
    const workspace = { ...this.host.workspace(), projects: state.projects };
    const setup =
      this.env.newComputer &&
      profile === PROFILES.athena &&
      this.env.workstationFolder !== undefined
        ? `This computer is new to the owner's folder (${this.store.root()}): it was used on another one before. Read setup/README.md there, check each item on this computer, do what you can, and ask the owner for the rest, sign-ins always.`
        : undefined;
    const text =
      briefing(workspace, {
        caller: conversation.id,
        projectId: conversation.coordinatorOf,
        work: this.#workItems(),
        ...(conversation.coordinatorOf === undefined
          ? {
              tasks: this.env.tasks.state().items,
              team: this.host.team.shown(),
            }
          : {
              studioWork: this.host.studioWork.endedIn(
                conversation.coordinatorOf,
              ),
            }),
        outcomes: rollupLine(
          outcomeRollup(
            (state.work ?? []).filter(
              (row) =>
                conversation.coordinatorOf === undefined ||
                row.projectId === conversation.coordinatorOf,
            ),
            Date.now(),
          ),
        ),
      }) || undefined;
    const clash =
      profile === PROFILES.athena && state.profile.operatingClashed === true
        ? clashNote(this.store.root())
        : undefined;
    return (
      [setup, clash, text, this.env.subscriptions()]
        .filter(Boolean)
        .join("\n\n") || undefined
    );
  }

  /** Changes what agents call the owner; empty removes it. */
  updatePersonalization(
    patch: UpdatePersonalization,
  ): Promise<Personalization> {
    return this.store.change(async (state) => {
      const nickname = patch.nickname ?? state.personalization?.nickname ?? "";
      const next: Personalization = nickname.trim() === "" ? {} : { nickname };
      return {
        state: {
          ...state,
          personalization: next.nickname === undefined ? undefined : next,
        },
        result: next,
      };
    });
  }
}
